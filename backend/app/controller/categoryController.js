import Category from "../models/category.js";
import handleResponse from "../utils/helper.js";
import getPagination from "../utils/pagination.js";
import { buildKey, getOrSet, getTTL, invalidate } from "../services/cacheService.js";
import { uploadToCloudinary } from "../services/mediaService.js";
import mongoose from "mongoose";
import { invalidateCategoryName } from "../services/entityNameCache.js";
import { buildSearchRegex } from "../utils/regex.js";
import { getHiddenCategoryIds } from "../services/categoryVisibilityService.js";
import {
  ALL_HEADER_LOCKED_FIELDS,
  isAllHeaderCategory,
} from "../services/defaultCategoryService.js";

function normalizeUrl(value) {
  if (!value || typeof value !== "string") return "";
  const normalized = value.trim();
  if (!normalized) return "";
  if (!/^https?:\/\//i.test(normalized)) {
    return "";
  }
  return normalized;
}

function categoryCacheKey({ tree = false, type = "all", publicOnly = false } = {}) {
  // Public (customer) responses only hold active categories, so they get their own keys.
  return buildKey(
    "catalog",
    "categories",
    `${publicOnly ? "public:" : ""}${tree ? "tree" : "flat"}:${type || "all"}`,
  );
}

// This router is mounted at both /admin/categories and /categories, and the
// seller panel also reads /admin/categories. Only a logged-in admin on the
// admin mount sees inactive categories; sellers and customers get active ones.
function isPublicCategoryRequest(req) {
  const onAdminMount = String(req.baseUrl || "").includes("/admin/");
  const isAdmin = String(req.user?.role || "").toLowerCase() === "admin";
  return !(onAdminMount && isAdmin);
}

function normalizeParentId(parentId) {
  if (!parentId) return null;
  const raw = String(parentId).trim();
  if (!raw || raw === "null" || raw === "undefined") return null;
  if (!mongoose.Types.ObjectId.isValid(raw)) return "__INVALID__";
  return raw;
}

async function validateParentForType(type, parentId) {
  if (type === "header") return true;
  if (!parentId) return false;

  try {
    const parent = await Category.findById(parentId).select("type").lean();
    if (!parent) return false;
    
    // Strict hierarchy check
    if (type === "category" && parent.type !== "header") return false;
    if (type === "subcategory" && parent.type !== "category") return false;
    
    return true;
  } catch (err) {
    return false;
  }
}

/* ===============================
   GET ALL CATEGORIES (Hierarchy)
 ================================ */
export const getCategories = async (req, res) => {
  try {
    const { flat, tree, type } = req.query;
    const publicOnly = isPublicCategoryRequest(req);
    const statusFilter = publicOnly ? { status: "active" } : {};

    if (tree === "true") {
      const cacheKey = categoryCacheKey({ tree: true, type: "header", publicOnly });
      const categories = await getOrSet(
        cacheKey,
        async () => {
          const selectFields = "name nameHi nameGu slug image iconId type parentId status headerColor headerFontColor headerIconColor";
          return Category.find({ type: "header", ...statusFilter })
            .select(selectFields)
            .populate({
              path: "children",
              match: statusFilter,
              select: selectFields,
              populate: {
                path: "children",
                match: statusFilter,
                select: selectFields,
              },
            })
            .sort({ sortOrder: 1, name: 1, _id: 1 })
            .lean();
        },
        getTTL("categories"),
      );
      return handleResponse(res, 200, "Category tree fetched", categories);
    }

    const pageParam = req.query.page;
    const limitParam = req.query.limit;
    if (pageParam != null || limitParam != null) {
      const { page, limit, skip } = getPagination(req, {
        defaultLimit: 25,
        maxLimit: 100,
      });
      const query = { ...statusFilter };
      if (type === "header" || type === "category" || type === "subcategory") {
        query.type = type;
      }
      const search = (req.query.search || "").trim();
      const parentId = req.query.parentId || req.query.parentId; // Support both naming variants

      if (search) {
        // P3-5: same substring search; user input is now regex-escaped.
        const safe = buildSearchRegex(String(search), { anchored: false });
        query.$or = [
          { name: safe },
          { slug: safe },
        ];
      }
      
      if (parentId && parentId !== "all") {
        query.parentId = parentId;
      }

      const [items, total] = await Promise.all([
        Category.find(query).sort({ sortOrder: 1, name: 1 }).skip(skip).limit(limit).lean(),
        Category.countDocuments(query),
      ]);
      return handleResponse(res, 200, "Categories fetched successfully", {
        items,
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      });
    }

    const query = {};
    if (type === "header" || type === "category" || type === "subcategory") {
      query.type = type;
    }
    const cacheKey = categoryCacheKey({ tree: false, type: query.type || "all", publicOnly });
    const categories = await getOrSet(
      cacheKey,
      async () => {
        const filter = { ...query };
        if (publicOnly) {
          // Skip inactive categories and anything under an inactive parent/header
          const hidden = await getHiddenCategoryIds();
          if (hidden.length) filter._id = { $nin: hidden };
        }
        return Category.find(filter).sort({ sortOrder: 1, name: 1, _id: 1 }).lean();
      },
      getTTL("categories"),
    );
    return handleResponse(
      res,
      200,
      "Categories fetched successfully",
      categories,
    );
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   CREATE CATEGORY
 ================================ */
export const createCategory = async (req, res) => {
  try {
    const categoryData = {};
    const allowedKeys = ["name", "nameHi", "nameGu", "slug", "description", "type", "parentId", "status", "iconId", "headerColor", "headerFontColor", "headerIconColor", "adminCommission", "adminCommissionType", "adminCommissionValue", "handlingFees", "handlingFeeType", "handlingFeeValue"];
    
    // Strict Whitelisting and Sanitization
    for (const key of allowedKeys) {
      if (Object.prototype.hasOwnProperty.call(req.body, key)) {
        const val = req.body[key];
        // Stripping objects {} that could cause cast errors in Mongoose
        if (val !== null && typeof val === "object" && !Array.isArray(val) && !(val instanceof mongoose.Types.ObjectId)) {
           continue;
        }
        categoryData[key] = val;
      }
    }
    
    // Handle Images
    if (req.file) {
      try {
        const url = await uploadToCloudinary(req.file.buffer, "categories", {
          mimeType: req.file.mimetype,
          resourceType: "image",
        });
        categoryData.image = url;
      } catch (err) {
        console.error("Cloudinary upload failed for category:", err);
      }
    } else if (typeof req.body.image === 'string' && req.body.image.startsWith('http')) {
      categoryData.image = req.body.image;
    } else {
       // FORCED FIX: Ensure no phantom object remains
       delete categoryData.image; 
    }

    // Explicitly validate Parent ID hierarchy
    const normalizedParentId = normalizeParentId(categoryData.parentId);
    if (normalizedParentId === "__INVALID__") {
      return handleResponse(res, 400, "The Parent ID format is invalid");
    }
    categoryData.parentId = normalizedParentId;

    const type = String(categoryData.type || "").trim();
    if (!["header", "category", "subcategory"].includes(type)) {
      return handleResponse(res, 400, `The category type is invalid: ${type}`);
    }

    const parentOk = await validateParentForType(type, categoryData.parentId);
    if (!parentOk) {
      if (type === "category") return handleResponse(res, 400, "Level 2 Category must be linked to a Level 1 Header category");
      if (type === "subcategory") return handleResponse(res, 400, "Level 3 Subcategory must be linked to a Level 2 Category");
    }

    // Final sanity check for unique slug to prevent catch block late failure
    const existing = await Category.findOne({ slug: categoryData.slug }).lean();
    if (existing) {
        return handleResponse(res, 400, "The URL Slug already exists; please use a unique name");
    }

    const category = await Category.create(categoryData);
    
    invalidate("cache:catalog:categories:*").catch(err => {
      console.warn("[Category] Cache invalidation failed:", err.message);
    });

    return handleResponse(res, 201, "Category created successfully", category);
  } catch (error) {
    if (error.code === 11000) return handleResponse(res, 400, "Duplicate record found; Slug must be unique");
    if (error?.name === "ValidationError" || error?.name === "CastError") return handleResponse(res, 400, error.message);
    return handleResponse(res, 500, `Category operation failed: ${error.message}`);
  }
};

/* ===============================
   UPDATE CATEGORY
 ================================ */
export const updateCategory = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(String(id || ""))) {
      return handleResponse(res, 400, "Invalid category ID");
    }

    const categoryData = {};
    const allowedKeys = ["name", "nameHi", "nameGu", "slug", "description", "type", "parentId", "status", "iconId", "headerColor", "headerFontColor", "headerIconColor", "adminCommission", "adminCommissionType", "adminCommissionValue", "handlingFees", "handlingFeeType", "handlingFeeValue"];
    
    for (const key of allowedKeys) {
      if (Object.prototype.hasOwnProperty.call(req.body, key)) {
        const val = req.body[key];
        if (val !== null && typeof val === "object" && !Array.isArray(val) && !(val instanceof mongoose.Types.ObjectId)) {
           continue;
        }
        categoryData[key] = val;
      }
    }

    if (req.file) {
      try {
        const url = await uploadToCloudinary(req.file.buffer, "categories", {
          mimeType: req.file.mimetype,
          resourceType: "image",
        });
        categoryData.image = url;
      } catch (err) {
        console.error("Cloudinary upload failed for category update:", err);
        return handleResponse(res, 400, `Image update failed: ${err.message}`);
      }
    } else if (typeof req.body.image === 'string' && req.body.image.startsWith('http')) {
      categoryData.image = req.body.image;
    } else if (req.body.image === "") {
        categoryData.image = "";
    } else {
        if (req.body.image && typeof req.body.image === 'object') delete categoryData.image;
    }

    const existing = await Category.findById(id).select("type parentId name slug").lean();
    if (!existing) return handleResponse(res, 404, "Category not found");

    // The default "All" header keeps its identity; only its look can change
    if (isAllHeaderCategory(existing)) {
      for (const field of ALL_HEADER_LOCKED_FIELDS) delete categoryData[field];
    }

    const hasParentId = Object.prototype.hasOwnProperty.call(categoryData, "parentId");
    if (hasParentId) {
      const normalizedParentId = normalizeParentId(categoryData.parentId);
      if (normalizedParentId === "__INVALID__") return handleResponse(res, 400, "Invalid parentId format");
      categoryData.parentId = normalizedParentId;
    }

    const type = String(categoryData.type || existing.type || "").trim();
    const parentToValidate = hasParentId ? categoryData.parentId : existing.parentId;
    
    const parentOk = await validateParentForType(type, parentToValidate);
    if (!parentOk) {
      if (type === "category") return handleResponse(res, 400, "Level 2 Category must be linked to a Level 1 Header category");
      if (type === "subcategory") return handleResponse(res, 400, "Level 3 Subcategory must be linked to a Level 2 Category");
    }

    const updatedCategory = await Category.findByIdAndUpdate(
      id,
      { $set: categoryData },
      { new: true, runValidators: true },
    );

    if (!updatedCategory) return handleResponse(res, 404, "Category not found");

    invalidate("cache:catalog:categories:*").catch(err => {
      console.warn("[Category] Cache invalidation failed:", err.message);
    });
    invalidateCategoryName(id).catch(err => {
      console.warn("[Category] Name cache invalidation failed:", err.message);
    });

    return handleResponse(res, 200, "Category updated successfully", updatedCategory);
  } catch (error) {
    if (error.code === 11000) return handleResponse(res, 400, "Slug already exists");
    if (error?.name === "ValidationError" || error?.name === "CastError") return handleResponse(res, 400, error.message);
    return handleResponse(res, 500, `Category operation failed: ${error.message}`);
  }
};



/* ===============================
   DELETE CATEGORY
 ================================ */
export const deleteCategory = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(String(id || ""))) {
      return handleResponse(res, 400, "Invalid category ID");
    }

    const target = await Category.findById(id).select("type name slug").lean();
    if (!target) return handleResponse(res, 404, "Category not found");
    if (isAllHeaderCategory(target)) {
      return handleResponse(
        res,
        400,
        'The "All" header category is a default and cannot be deleted. You can still edit its icon, image and colours.',
      );
    }

    const deleteWithChildren = async (parentId) => {
      const children = await Category.find({ parentId }).select("_id").lean();
      for (const child of children) {
        await deleteWithChildren(child._id);
      }
      await Category.findByIdAndDelete(parentId);
    };

    await deleteWithChildren(id);
    
    invalidate("cache:catalog:categories:*").catch(err => {
      console.warn("[Category] Cache invalidation failed:", err.message);
    });
    invalidateCategoryName(id).catch(err => {
      console.warn("[Category] Name cache invalidation failed:", err.message);
    });

    return handleResponse(res, 200, "Category and all descendants deleted");
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   BULK UPDATE CATEGORY ORDER
 ================================ */
export const updateCategoryOrders = async (req, res) => {
  try {
    const { categories } = req.body; // Array of { id, sortOrder }
    
    if (!Array.isArray(categories)) {
      return handleResponse(res, 400, "Invalid data format. Expected an array of categories.");
    }

    const bulkOps = categories.map((cat) => ({
      updateOne: {
        filter: { _id: cat.id },
        update: { sortOrder: cat.sortOrder }
      }
    }));

    if (bulkOps.length > 0) {
      await Category.bulkWrite(bulkOps);
      invalidateCategoryName(); // Clear caches if necessary
      
      // Also invalidate specific category caches
      // Covers both the admin and the public (active-only) keys
      invalidate("cache:catalog:categories:*");
    }

    return handleResponse(res, 200, "Category order updated successfully");
  } catch (error) {
    console.error("Error updating category order:", error);
    return handleResponse(res, 500, "Server error during reorder", error.message);
  }
};
