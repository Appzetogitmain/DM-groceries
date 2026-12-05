import React from "react";
import { Link, useLocation } from "react-router-dom";
import { Heart, Plus, Minus, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useWishlist } from "../../context/WishlistContext";
import { useCart } from "../../context/CartContext";
import { useToast } from "@shared/components/ui/Toast";
import { useCartAnimation } from "../../context/CartAnimationContext";
import { applyCloudinaryTransform } from "@/core/utils/imageUtils";
import {
  pickDefaultVariant,
  getVariantKey,
  getVariantStock,
  getVariantPricing,
} from "../../utils/variantUtils";

import { motion, AnimatePresence } from "framer-motion";
import { Clock } from "lucide-react";

import { useProductDetail } from "../../context/ProductDetailContext";
import { useTranslation } from "react-i18next";
import { getLocalizedItemLabel as itemName } from "../../i18n/format";
import { translateEta } from "../../i18n/format";

const ProductCard = React.memo(
  ({ product, badge, className, compact = false, neutralBg = false }) => {
    const { toggleWishlist: toggleWishlistGlobal, isInWishlist } =
      useWishlist();
    const { cart, addToCart, updateQuantity, removeFromCart } = useCart();
    const { showToast } = useToast();
    const { t } = useTranslation();
    const { animateAddToCart, animateRemoveFromCart } = useCartAnimation();

    const { openProduct } = useProductDetail();
    const [showHeartPopup, setShowHeartPopup] = React.useState(false);
    
    const location = useLocation();
    const isWishlistPage = location.pathname === '/wishlist';

    const imageRef = React.useRef(null);

    // Multi-variant products: show the first variant that is not out of stock (its price,
    // stock and name). Card is out of stock only if ALL variants are.
    const defaultVariant = React.useMemo(() => {
      const picked = pickDefaultVariant(product);
      if (!picked) return null;

      const pricing = getVariantPricing(picked, product);
      return {
        key: getVariantKey(picked),
        name: String(picked?.name || "").trim(),
        displayPrice: pricing.displayPrice || Number(product?.price || 0),
        displayOriginalPrice: pricing.originalPrice,
        discountPercent: pricing.discountPercent,
        stock: getVariantStock(picked, product),
      };
    }, [product]);

    const productId = product.id || product._id;
    const variantKey = String(defaultVariant?.key || "").trim();
    const cartKey = `${productId}::${variantKey || ""}`;

    const cartItem = React.useMemo(
      () =>
        cart.find(
          (item) =>
            !item.packageId && // combo items are separate cart lines with fixed qty
            `${item.id || item._id}::${String(item.variantSku || "").trim()}` ===
            cartKey,
        ),
      [cart, cartKey],
    );
    const quantity = cartItem ? cartItem.quantity : 0;
    const isWishlisted = isInWishlist(product.id || product._id);

    const handleProductClick = React.useCallback(
      (e) => {
        if (openProduct) {
          e.preventDefault();
          openProduct(product);
        }
      },
      [openProduct, product],
    );

    const toggleWishlist = React.useCallback(
      (e) => {
        e.preventDefault();
        e.stopPropagation();

        if (!isWishlisted) {
          setShowHeartPopup(true);
          setTimeout(() => setShowHeartPopup(false), 1000);
        }

        toggleWishlistGlobal(product);
        showToast(
          isWishlisted
            ? t("wishlist.removedItem", { name: itemName(product) })
            : t("wishlist.addedItem", { name: itemName(product) }),
          isWishlisted ? "info" : "success",
        );
      },
      [isWishlisted, toggleWishlistGlobal, product, showToast, t],
    );

    const handleAddToCart = React.useCallback(
      async (e) => {
        e.preventDefault();
        e.stopPropagation();

        const currentStock = defaultVariant ? defaultVariant.stock : (product?.stock || 0);
        if (currentStock <= 0) {
          showToast(t("product.outOfStockToast"), "error");
          return;
        }

        const added = await addToCart({
          ...product,
          variantSku: variantKey,
          variantName: defaultVariant?.name || "",
        });
        if (added === false) return; // vendor-conflict popup was shown instead

        if (imageRef.current) {
          animateAddToCart(
            imageRef.current.getBoundingClientRect(),
            product.image,
          );
        }
        
        if (isWishlistPage && isWishlisted) {
          toggleWishlistGlobal(product);
        }
      },
      [animateAddToCart, product, addToCart, variantKey, defaultVariant?.name, isWishlistPage, isWishlisted, toggleWishlistGlobal, defaultVariant, showToast, t],
    );

    const handleIncrement = React.useCallback(
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        const currentStock = defaultVariant ? defaultVariant.stock : (product?.stock || 0);
        if (quantity >= currentStock) {
           showToast(t("product.onlyUnitsAvailable", { count: currentStock }), "error");
           return;
        }
        updateQuantity(productId, 1, variantKey);
      },
      [updateQuantity, productId, variantKey, quantity, defaultVariant, product?.stock, showToast, t],
    );

    const handleDecrement = React.useCallback(
      (e) => {
        e.preventDefault();
        e.stopPropagation();

        if (quantity === 1) {
          animateRemoveFromCart(product.image);
          removeFromCart(productId, variantKey);
        } else {
          updateQuantity(productId, -1, variantKey);
        }
      },
      [
        quantity,
        animateRemoveFromCart,
        product.image,
        removeFromCart,
        productId,
        updateQuantity,
        variantKey,
      ],
    );

    return (
      <div
        className={cn(
          "flex-shrink-0 w-full rounded-xl sm:rounded-2xl overflow-hidden flex flex-col h-full shadow-sm cursor-pointer transition-all duration-300 hover:scale-[1.02]",
          compact
            ? "bg-white border-[1.5px] border-[#1A4516]/30 shadow-[0_8px_20px_-8px_rgba(0,0,0,0.08)]"
            : neutralBg
              ? "bg-white border border-slate-100 shadow-[0_8px_20px_-8px_rgba(0,0,0,0.08)]"
              : "bg-[#1A4516]/10 border border-[#1A4516]/20",
          className,
        )}
        onClick={handleProductClick}>
        {/* Top Image Section */}
        <div className="relative">
          {/* Badge (Custom or Discount) */}
          {(badge ||
            product.discount ||
            defaultVariant?.discountPercent > 0) && (
              <div
                className={cn(
                  "absolute z-10 bg-[#1A4516] text-white font-[900] rounded-md shadow-sm uppercase tracking-wider flex items-center justify-center",
                  compact
                    ? "top-2 left-2 px-1.5 py-0.5 text-[7px]"
                    : "top-2 left-2 px-1 py-0.5 text-[7px] sm:top-3 sm:left-3 sm:px-2 sm:py-1 sm:text-[9px]",
                )}>
                {badge ||
                  product.discount ||
                  t("product.percentOff", { percent: defaultVariant?.discountPercent })}
              </div>
            )}

          <button
            onClick={toggleWishlist}
            className={cn(
              "absolute z-10 bg-white/90 backdrop-blur-sm rounded-full shadow-lg flex items-center justify-center cursor-pointer hover:bg-white transition-all active:scale-90",
              compact
                ? "top-2 right-2 h-7 w-7"
                : "top-2 right-2 h-6.5 w-6.5 sm:top-3 sm:right-3 sm:h-8 sm:w-8",
            )}>
            <motion.div
              whileTap={{ scale: 0.8 }}
              animate={isWishlisted ? { scale: [1, 1.2, 1] } : {}}>
              <Heart
                size={compact ? 12 : 14}
                className={cn(
                  isWishlisted
                    ? "text-red-500 fill-current"
                    : "text-neutral-400",
                )}
              />
            </motion.div>
          </button>

          <AnimatePresence>
            {showHeartPopup && (
              <motion.div
                initial={{ scale: 0.5, opacity: 1, y: 0 }}
                animate={{ scale: 2, opacity: 0, y: -40 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.8, ease: "easeOut" }}
                className="absolute top-3 right-3 z-50 pointer-events-none text-red-500">
                <Heart size={24} fill="currentColor" />
              </motion.div>
            )}
          </AnimatePresence>

          <div
            className={cn(
              "block w-full overflow-hidden flex items-center justify-center aspect-square bg-white",
            )}>
            <img
              ref={imageRef}
              src={applyCloudinaryTransform(product.image, "f_auto,q_auto:good,w_600")}
              alt={itemName(product)}
              loading="lazy"
              decoding="async"
              className="w-full h-full object-cover"
            />
          </div>
        </div>

        {/* Info Section */}
        <div
          className={cn(
            "flex flex-col flex-1",
            compact
              ? "p-2 pt-1 gap-0"
              : "bg-white/40 p-1.5 pt-2 sm:p-3 sm:pt-4 gap-0.5",
          )}>
          <div className="flex items-center gap-1 mb-0.5 sm:gap-1.5 sm:mb-1">
            <div
              className={cn(
                "border-2 border-[#1A4516] rounded-full flex items-center justify-center",
                compact ? "h-2.5 w-2.5" : "h-2.5 w-2.5 sm:h-3.5 sm:w-3.5",
              )}>
              <div
                className={cn(
                  "bg-[#1A4516] rounded-full",
                  compact ? "h-0.5 w-0.5" : "h-1 w-1",
                )}
              />
            </div>
            <div
              className={cn(
                "bg-[#F5FBF5] text-[#1A4516] font-bold rounded px-1.5 py-0 tracking-wide",
                compact ? "text-[8px]" : "text-[8px] sm:text-[9px]",
              )}>
              {defaultVariant?.name || (product.weight && product.weight !== "1 unit" ? product.weight : t("product.oneUnit"))}
            </div>
          </div>

          <div className={cn(compact ? "h-8" : "h-8 sm:h-9")}>
            <h4
              className={cn(
                "font-[600] text-[#1A1A1A] leading-tight line-clamp-2",
                compact ? "text-[10.5px]" : "text-[12px] sm:text-[13px]",
              )}>
              {itemName(product)}
            </h4>
          </div>

          {/* Stock Info */}
          {(() => {
            const currentStock = defaultVariant ? defaultVariant.stock : (product?.stock || 0);
            return currentStock <= 0 ? (
              <div className="text-red-500 font-bold text-[9px] sm:text-[10px] mt-0.5">
                {t("product.outOfStock")}
              </div>
            ) : currentStock <= (product.lowStockAlert || 5) ? (
              <div className="text-orange-500 font-bold text-[9px] sm:text-[10px] mt-0.5">
                Only {currentStock} left!
              </div>
            ) : null;
          })()}

          {/* Delivery Time & Unit info */}
          <div className="flex items-center gap-1 text-gray-500 mt-0.5 mb-1 sm:gap-1.5 sm:mt-1 sm:mb-2">
            <Clock size={compact ? 9 : 10} className="text-[#1A4516]/80" />
            <span
              className={cn(
                "font-semibold",
                compact ? "text-[8px]" : "text-[9px] sm:text-[10px]",
              )}>
              {translateEta(t, product.deliveryTime || "8-12 mins")}
            </span>
          </div>

          {/* Price Row / ADD Button Combination for compact */}
          <div className="mt-auto flex items-center justify-between gap-1">
            <div className="flex flex-col">
              <span
                className={cn(
                  "font-[1000] text-[#1A1A1A]",
                  compact ? "text-[11px]" : "text-[13px] sm:text-sm",
                )}>
                ₹{defaultVariant?.displayPrice || product.price}
              </span>
              {defaultVariant?.displayOriginalPrice && (
                <span
                  className={cn(
                    "font-medium text-gray-400 line-through leading-none",
                    compact ? "text-[8px]" : "text-[9px] sm:text-[10px]",
                  )}>
                  ₹{defaultVariant.displayOriginalPrice}
                </span>
              )}
            </div>

            {/* ADD Button / Quantity Selector (Always in price row) */}
            <div className="flex">
              {(() => {
                const currentStock = defaultVariant ? defaultVariant.stock : (product?.stock || 0);
                return quantity > 0 ? (
                  <div
                    className={cn(
                      "flex items-center bg-white border-[1.5px] border-[#1A4516] rounded-lg p-0.5 justify-between",
                      compact ? "min-w-[60px]" : "min-w-[68px] sm:min-w-[90px] md:min-w-[100px]",
                    )}>
                    <button
                      onClick={handleDecrement}
                      className="p-0.5 px-0.5 text-[#1A4516] active:scale-90 transition-transform sm:p-1 sm:px-1">
                      <Minus size={compact ? 10 : 12} strokeWidth={3.5} />
                    </button>
                    <span
                      className={cn(
                        "font-black text-[#1A4516]",
                        compact ? "text-[10px]" : "text-[11px] sm:text-[13px] md:text-sm",
                      )}>
                      {quantity}
                    </span>
                    <button
                      onClick={handleIncrement}
                      disabled={quantity >= currentStock}
                      className="p-0.5 px-0.5 text-[#1A4516] active:scale-90 transition-transform sm:p-1 sm:px-1 disabled:opacity-50 disabled:cursor-not-allowed">
                      <Plus size={compact ? 10 : 12} strokeWidth={3.5} />
                    </button>
                  </div>
                ) : currentStock <= 0 ? (
                  <div
                    className={cn(
                      "bg-gray-100 text-gray-400 border-[1.5px] border-gray-200 rounded-lg font-bold text-center flex items-center justify-center uppercase tracking-wide leading-none",
                      compact
                        ? "px-1.5 py-1 text-[8px] min-w-[60px]"
                        : "px-2 py-1.5 text-[9px] sm:px-3 sm:py-2 sm:text-[10px] md:text-[11px] md:px-4 md:py-2.5",
                    )}>
                    {t("product.outOfStockCaps")}
                  </div>
                ) : (
                  <button
                    onClick={handleAddToCart}
                    className={cn(
                      "bg-white border-[1.5px] border-[#1A4516] text-[#1A4516] rounded-lg font-black shadow-sm hover:bg-[#1A4516]/5 mb-0 transition-all uppercase tracking-wide leading-none active:scale-95",
                      compact
                        ? "px-2.5 py-1 text-[10px]"
                        : "px-3.5 py-1.5 text-[11px] sm:px-7 sm:py-2 sm:text-[13px] md:text-sm md:px-8 md:py-2.5",
                    )}>
                    {t("product.add")}
                  </button>
                );
              })()}
            </div>
          </div>
        </div>
      </div>
    );
  },
);

export default ProductCard;
