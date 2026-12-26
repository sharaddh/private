import { Router } from "express";
import { authenticate, requireRole } from "../middleware/auth";
import { asyncHandler } from "../middleware/asyncHandler";
import * as warehouseAggController from "../controllers/warehouseAggregate.controller";
import * as warehouseLensStockController from "../controllers/warehouseLensStock.controller";
import * as warehouseInventoryController from "../controllers/warehouseInventory.controller";
import * as warehouseDemandController from "../controllers/warehouseDemand.controller";

const router = Router();
router.use(authenticate);

// Staff use the read-only warehouse tab in Inventory. Scope selects a dataset,
// never a permission. All other routes follow the owner-only warehouse login.
router.get(
  "/lens-stock/list",
  requireRole("owner", "staff"),
  asyncHandler(warehouseLensStockController.list)
);
router.use(requireRole("owner"));

// Warehouse aggregate (cross-branch + warehouse) read endpoints
router.get("/inventory/stats", asyncHandler(warehouseAggController.getStats));
router.get("/inventory", asyncHandler(warehouseAggController.listInventory));
router.get("/lens-stock", asyncHandler(warehouseAggController.listLensStock));

// Warehouse lens stock CRUD
router.post("/lens-stock", asyncHandler(warehouseLensStockController.create));
router.get("/lens-stock/:id", asyncHandler(warehouseLensStockController.getById));
router.put("/lens-stock/:id", asyncHandler(warehouseLensStockController.rename));
router.delete("/lens-stock/:id", asyncHandler(warehouseLensStockController.remove));
router.put("/lens-stock/:id/quantity", asyncHandler(warehouseLensStockController.updateQuantity));
router.put("/lens-stock/:id/quantities", asyncHandler(warehouseLensStockController.bulkUpdate));

// Warehouse inventory CRUD
router.post("/inventory", asyncHandler(warehouseInventoryController.create));
router.get("/inventory/list", asyncHandler(warehouseInventoryController.list));
router.get("/inventory/:id", asyncHandler(warehouseInventoryController.getById));
router.put("/inventory/:id", asyncHandler(warehouseInventoryController.update));
router.delete("/inventory/:id", asyncHandler(warehouseInventoryController.remove));
router.put("/inventory/:id/stock", asyncHandler(warehouseInventoryController.adjustStock));

// Warehouse demand lists (full lifecycle: open -> sent -> closed)
router.get("/demands", asyncHandler(warehouseDemandController.list));
router.post("/demands", asyncHandler(warehouseDemandController.create));
router.get("/demands/:id", asyncHandler(warehouseDemandController.getById));
router.put("/demands/:id", asyncHandler(warehouseDemandController.updateItems));
router.post("/demands/:id/send", asyncHandler(warehouseDemandController.send));
router.post("/demands/:id/close", asyncHandler(warehouseDemandController.close));
router.delete("/demands/:id", asyncHandler(warehouseDemandController.remove));

export default router;
