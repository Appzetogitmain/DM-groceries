/**
 * Bull-backed implementation of `jobSchedulerPort`.
 *
 * All previously-inline calls to `sellerTimeoutQueue.add(...)` and
 * `deliveryTimeoutQueue.add(...)` live here. Domain services no longer touch
 * Bull directly.
 *
 * Behaviour is byte-identical to the inline code that used to live in
 * orderWorkflowService.js: same delays, same jobIds, same race-with-timeout
 * pattern, same warning logs with the same `scope` values.
 */

import {
  sellerTimeoutQueue,
  sellerReminderQueue,
  deliveryTimeoutQueue,
  returnPickupTimeoutQueue,
  paymentTimeoutQueue,
  paymentReminderQueue,
  JOB_NAMES,
} from "../../queues/orderQueues.js";
import {
  DEFAULT_SELLER_TIMEOUT_MS,
  DEFAULT_SELLER_REMINDER_MS,
  DEFAULT_DELIVERY_TIMEOUT_MS,
  DEFAULT_RETURN_PICKUP_TIMEOUT_MS,
  DEFAULT_CUSTOMER_PAYMENT_TIMEOUT_MS,
  DEFAULT_CUSTOMER_PAYMENT_REMINDER_MS,
} from "../../constants/orderWorkflow.js";
import logger from "../logger.js";

const BULL_ADD_TIMEOUT_MS = () =>
  parseInt(process.env.BULL_ADD_TIMEOUT_MS || "10000", 10);

function sellerJobId(orderId) {
  return `order:${orderId}:seller`;
}

function sellerReminderJobId(orderId) {
  return `order:${orderId}:seller-reminder`;
}

function deliveryJobId(orderId, attempt) {
  return `order:${orderId}:delivery:${attempt}`;
}

function returnPickupJobId(orderId, attempt) {
  return `order:${orderId}:return-pickup:${attempt}`;
}

function paymentJobId(orderId) {
  return `order:${orderId}:payment`;
}

function paymentReminderJobId(orderId) {
  return `order:${orderId}:payment-reminder`;
}

async function raceWithTimeout(promise, timeoutMs, timeoutMessage) {
  return Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error(timeoutMessage)), timeoutMs),
    ),
  ]);
}

async function scheduleSellerTimeout(orderId) {
  const delay = DEFAULT_SELLER_TIMEOUT_MS();
  const addPromise = sellerTimeoutQueue
    .add(
      JOB_NAMES.SELLER_TIMEOUT,
      { orderId },
      {
        delay,
        jobId: sellerJobId(orderId),
        removeOnComplete: true,
      },
    )
    .catch((err) => {
      logger.warn("scheduleSellerTimeoutJob add failed", {
        scope: "scheduleSellerTimeoutJob",
        orderId,
        error: err.message,
      });
    });
  const timeoutMs = BULL_ADD_TIMEOUT_MS();
  try {
    await raceWithTimeout(
      addPromise,
      timeoutMs,
      `seller-timeout queue add exceeded ${timeoutMs}ms`,
    );
  } catch (e) {
    logger.warn("scheduleSellerTimeoutJob timed out", {
      scope: "scheduleSellerTimeoutJob",
      orderId,
      error: e.message,
    });
  }
}

async function scheduleSellerReminder(orderId) {
  const addPromise = sellerReminderQueue
    .add(
      JOB_NAMES.SELLER_REMINDER,
      { orderId },
      {
        delay: DEFAULT_SELLER_REMINDER_MS(),
        jobId: sellerReminderJobId(orderId),
        removeOnComplete: true,
      },
    )
    .catch((err) => {
      logger.warn("scheduleSellerReminderJob add failed", {
        scope: "scheduleSellerReminderJob",
        orderId,
        error: err.message,
      });
    });
  const timeoutMs = BULL_ADD_TIMEOUT_MS();
  try {
    await raceWithTimeout(
      addPromise,
      timeoutMs,
      `seller-reminder queue add exceeded ${timeoutMs}ms`,
    );
  } catch (e) {
    logger.warn("scheduleSellerReminderJob timed out", {
      scope: "scheduleSellerReminderJob",
      orderId,
      error: e.message,
    });
  }
}

async function removeSellerReminder(orderId) {
  const timeoutMs = BULL_ADD_TIMEOUT_MS();
  const work = (async () => {
    const job = await sellerReminderQueue.getJob(sellerReminderJobId(orderId));
    if (job) await job.remove();
  })().catch((err) => {
    logger.warn("removeSellerReminderJob get/remove failed", {
      scope: "removeSellerReminderJob",
      orderId,
      error: err.message,
    });
  });
  try {
    await raceWithTimeout(
      work,
      timeoutMs,
      `remove seller reminder job exceeded ${timeoutMs}ms`,
    );
  } catch (e) {
    logger.warn("removeSellerReminderJob timed out", {
      scope: "removeSellerReminderJob",
      orderId,
      error: e.message,
    });
  }
}

async function removeSellerTimeout(orderId) {
  const timeoutMs = BULL_ADD_TIMEOUT_MS();
  const work = (async () => {
    const job = await sellerTimeoutQueue.getJob(sellerJobId(orderId));
    if (job) await job.remove();
  })().catch((err) => {
    logger.warn("removeSellerTimeoutJob get/remove failed", {
      scope: "removeSellerTimeoutJob",
      orderId,
      error: err.message,
    });
  });
  try {
    await raceWithTimeout(
      work,
      timeoutMs,
      `remove seller job exceeded ${timeoutMs}ms`,
    );
  } catch (e) {
    logger.warn("removeSellerTimeoutJob timed out", {
      scope: "removeSellerTimeoutJob",
      orderId,
      error: e.message,
    });
  }
}

async function scheduleDeliveryTimeout(orderId, attempt = 1) {
  const delay = DEFAULT_DELIVERY_TIMEOUT_MS();
  const jobId = deliveryJobId(orderId, attempt);
  const addPromise = deliveryTimeoutQueue
    .add(
      JOB_NAMES.DELIVERY_TIMEOUT,
      { orderId, attempt },
      {
        delay,
        jobId,
        removeOnComplete: true,
      },
    )
    .catch((err) => {
      logger.warn("scheduleDeliveryTimeoutJob add failed", {
        scope: "scheduleDeliveryTimeoutJob",
        orderId,
        error: err.message,
      });
    });
  const timeoutMs = BULL_ADD_TIMEOUT_MS();
  try {
    await raceWithTimeout(
      addPromise,
      timeoutMs,
      `delivery-timeout queue add exceeded ${timeoutMs}ms`,
    );
  } catch (e) {
    logger.warn("scheduleDeliveryTimeoutJob timed out", {
      scope: "scheduleDeliveryTimeoutJob",
      orderId,
      error: e.message,
    });
  }
}

async function removeDeliveryTimeout(orderId, attempt = 1) {
  const timeoutMs = BULL_ADD_TIMEOUT_MS();
  const jobKey = deliveryJobId(orderId, attempt);
  const work = (async () => {
    const job = await deliveryTimeoutQueue.getJob(jobKey);
    if (job) await job.remove();
  })().catch((err) => {
    logger.warn("removeDeliveryTimeoutJob get/remove failed", {
      scope: "removeDeliveryTimeoutJob",
      orderId,
      error: err.message,
    });
  });
  try {
    await raceWithTimeout(
      work,
      timeoutMs,
      `remove delivery job exceeded ${timeoutMs}ms`,
    );
  } catch (e) {
    logger.warn("removeDeliveryTimeoutJob timed out", {
      scope: "removeDeliveryTimeoutJob",
      orderId,
      error: e.message,
    });
  }
}

async function scheduleReturnPickupTimeout(orderId, attempt = 1) {
  const delay = DEFAULT_RETURN_PICKUP_TIMEOUT_MS();
  const jobId = returnPickupJobId(orderId, attempt);
  const addPromise = returnPickupTimeoutQueue
    .add(
      JOB_NAMES.RETURN_PICKUP_TIMEOUT,
      { orderId, attempt },
      {
        delay,
        jobId,
        removeOnComplete: true,
      },
    )
    .catch((err) => {
      logger.warn("scheduleReturnPickupTimeoutJob add failed", {
        scope: "scheduleReturnPickupTimeoutJob",
        orderId,
        error: err.message,
      });
    });
  const timeoutMs = BULL_ADD_TIMEOUT_MS();
  try {
    await raceWithTimeout(
      addPromise,
      timeoutMs,
      `return-pickup-timeout queue add exceeded ${timeoutMs}ms`,
    );
  } catch (e) {
    logger.warn("scheduleReturnPickupTimeoutJob timed out", {
      scope: "scheduleReturnPickupTimeoutJob",
      orderId,
      error: e.message,
    });
  }
}

async function removeReturnPickupTimeout(orderId, attempt = 1) {
  const timeoutMs = BULL_ADD_TIMEOUT_MS();
  const jobKey = returnPickupJobId(orderId, attempt);
  const work = (async () => {
    const job = await returnPickupTimeoutQueue.getJob(jobKey);
    if (job) await job.remove();
  })().catch((err) => {
    logger.warn("removeReturnPickupTimeoutJob get/remove failed", {
      scope: "removeReturnPickupTimeoutJob",
      orderId,
      error: err.message,
    });
  });
  try {
    await raceWithTimeout(
      work,
      timeoutMs,
      `remove return-pickup job exceeded ${timeoutMs}ms`,
    );
  } catch (e) {
    logger.warn("removeReturnPickupTimeoutJob timed out", {
      scope: "removeReturnPickupTimeoutJob",
      orderId,
      error: e.message,
    });
  }
}

async function schedulePaymentTimeout(orderId) {
  const delay = 5 * 60 * 1000; // 5 minutes
  const addPromise = paymentTimeoutQueue
    .add(
      JOB_NAMES.PAYMENT_TIMEOUT,
      { orderId },
      {
        delay,
        jobId: paymentJobId(orderId),
        removeOnComplete: true,
      },
    )
    .catch((err) => {
      logger.warn("schedulePaymentTimeoutJob add failed", {
        scope: "schedulePaymentTimeoutJob",
        orderId,
        error: err.message,
      });
    });
  const timeoutMs = BULL_ADD_TIMEOUT_MS();
  try {
    await raceWithTimeout(
      addPromise,
      timeoutMs,
      `payment-timeout queue add exceeded ${timeoutMs}ms`,
    );
  } catch (e) {
    logger.warn("schedulePaymentTimeoutJob timed out", {
      scope: "schedulePaymentTimeoutJob",
      orderId,
      error: e.message,
    });
  }
}

async function removePaymentTimeout(orderId) {
  const timeoutMs = BULL_ADD_TIMEOUT_MS();
  const work = (async () => {
    const job = await paymentTimeoutQueue.getJob(paymentJobId(orderId));
    if (job) await job.remove();
  })().catch((err) => {
    logger.warn("removePaymentTimeoutJob get/remove failed", {
      scope: "removePaymentTimeoutJob",
      orderId,
      error: err.message,
    });
  });
  try {
    await raceWithTimeout(
      work,
      timeoutMs,
      `remove payment job exceeded ${timeoutMs}ms`,
    );
  } catch (e) {
    logger.warn("removePaymentTimeoutJob timed out", {
      scope: "removePaymentTimeoutJob",
      orderId,
      error: e.message,
    });
  }
}

async function schedulePaymentReminder(orderId) {
  const delay = DEFAULT_CUSTOMER_PAYMENT_REMINDER_MS(); // 3 minutes elapsed = 2 minutes remaining
  const addPromise = paymentReminderQueue
    .add(
      JOB_NAMES.PAYMENT_REMINDER,
      { orderId },
      {
        delay,
        jobId: paymentReminderJobId(orderId),
        removeOnComplete: true,
      },
    )
    .catch((err) => {
      logger.warn("schedulePaymentReminderJob add failed", {
        scope: "schedulePaymentReminderJob",
        orderId,
        error: err.message,
      });
    });
  const timeoutMs = BULL_ADD_TIMEOUT_MS();
  try {
    await raceWithTimeout(
      addPromise,
      timeoutMs,
      `payment-reminder queue add exceeded ${timeoutMs}ms`,
    );
  } catch (e) {
    logger.warn("schedulePaymentReminderJob timed out", {
      scope: "schedulePaymentReminderJob",
      orderId,
      error: e.message,
    });
  }
}

async function removePaymentReminder(orderId) {
  const timeoutMs = BULL_ADD_TIMEOUT_MS();
  const work = (async () => {
    const job = await paymentReminderQueue.getJob(paymentReminderJobId(orderId));
    if (job) await job.remove();
  })().catch((err) => {
    logger.warn("removePaymentReminderJob get/remove failed", {
      scope: "removePaymentReminderJob",
      orderId,
      error: err.message,
    });
  });
  try {
    await raceWithTimeout(
      work,
      timeoutMs,
      `remove payment reminder job exceeded ${timeoutMs}ms`,
    );
  } catch (e) {
    logger.warn("removePaymentReminderJob timed out", {
      scope: "removePaymentReminderJob",
      orderId,
      error: e.message,
    });
  }
}

export const bullJobScheduler = {
  scheduleSellerTimeout,
  removeSellerTimeout,
  scheduleSellerReminder,
  removeSellerReminder,
  scheduleDeliveryTimeout,
  removeDeliveryTimeout,
  scheduleReturnPickupTimeout,
  removeReturnPickupTimeout,
  schedulePaymentTimeout,
  removePaymentTimeout,
  schedulePaymentReminder,
  removePaymentReminder,
};

export default bullJobScheduler;
