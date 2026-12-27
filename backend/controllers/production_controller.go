package controllers

import (
	"app-sistem-akuntansi/models"
	"app-sistem-akuntansi/services"
	"app-sistem-akuntansi/utils"
	"errors"
	"log"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

type ProductionController struct{ DB *gorm.DB }

// Revenue excludes shipping and taxes. Allocate the final header discount and
// approved returns to each line, including invoices with multiple products.
const productionProfit = `
WITH returned AS (
 SELECT i.sale_item_id,sum(i.quantity) qty FROM sale_return_items i
 JOIN sale_returns r ON r.id=i.sale_return_id
 WHERE r.status='APPROVED' AND i.deleted_at IS NULL AND r.deleted_at IS NULL GROUP BY 1
), sold AS (
 SELECT i.product_id, i.quantity-coalesce(r.qty,0) qty,
 (i.quantity-coalesce(r.qty,0))::numeric/i.quantity fraction,
 i.line_total*(1-coalesce(s.discount_amount/nullif(s.subtotal,0),0)) revenue,
 i.actual_cogs_amount cost
 FROM sale_items i JOIN sales s ON s.id=i.sale_id JOIN products p ON p.id=i.product_id
 LEFT JOIN returned r ON r.sale_item_id=i.id
 WHERE i.deleted_at IS NULL AND s.deleted_at IS NULL AND i.quantity>0
 AND p.production_kind IN ('SEMI','FINISHED') AND s.status NOT IN ('CANCELLED','DRAFT','PENDING','CONFIRMED')
 AND EXISTS (SELECT 1 FROM unified_journal_ledger j WHERE j.source_type='SALE' AND j.source_id=s.id AND j.status='POSTED' AND j.deleted_at IS NULL)
)
SELECT product_id,sum(qty) quantity,round(sum(revenue*fraction)::numeric,2) revenue,
sum(round((cost*fraction)::numeric,2)) cost FROM sold GROUP BY 1 ORDER BY 1`

func (pc ProductionController) Enabled(c *gin.Context) {
	var setting models.Settings
	if err := pc.DB.Select("company_type").First(&setting).Error; err != nil || !services.ManufacturingEnabled(pc.DB, setting.CompanyType) {
		c.AbortWithStatusJSON(403, gin.H{"error": "Modul produksi hanya tersedia untuk profil manufaktur atau perusahaan dengan riwayat produksi."})
		return
	}
	c.Next()
}
func (pc ProductionController) List(c *gin.Context) {
	var products []models.Product
	var boms []models.BOM
	var orders []models.ProductionOrder
	var sales []struct {
		ID        uint   `json:"id"`
		Code      string `json:"code"`
		ProductID uint   `json:"product_id"`
		Quantity  int    `json:"quantity"`
	}
	var profit []struct {
		ProductID uint    `json:"product_id"`
		Quantity  int     `json:"quantity"`
		Revenue   float64 `json:"revenue"`
		Cost      float64 `json:"cost"`
	}
	db := pc.DB.WithContext(c.Request.Context())
	role := strings.ToLower(c.GetString("role"))
	finance := role == "admin" || models.IsFinanceManagerRole(role) || role == "director"
	canPost := false
	var chart services.ManufacturingChart
	err := db.Transaction(func(tx *gorm.DB) error {
		if err := tx.Exec("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY").Error; err != nil {
			return err
		}
		if err := tx.Select("id,code,name,unit,stock,production_kind,reserved_production,production_value,cost_price,purchase_price,is_assembly").Where("is_active AND NOT is_service").Order("code").Find(&products).Error; err != nil {
			return err
		}
		if err := tx.Preload("Items").Order("code").Find(&boms).Error; err != nil {
			return err
		}
		if err := tx.Preload("Lines").Preload("Events", func(q *gorm.DB) *gorm.DB { return q.Order("id") }).Order("id DESC").Find(&orders).Error; err != nil {
			return err
		}
		if err := tx.Raw(`SELECT s.id,s.code,i.product_id,sum(i.quantity) quantity FROM sales s JOIN sale_items i ON i.sale_id=s.id
 WHERE s.type='ORDER' AND s.status='CONFIRMED' AND i.deleted_at IS NULL AND s.deleted_at IS NULL GROUP BY s.id,s.code,i.product_id ORDER BY s.id DESC`).Scan(&sales).Error; err != nil {
			return err
		}
		if role == "admin" || models.IsFinanceManagerRole(role) {
			uid, uidErr := utils.GetUserIDFromContext(c)
			if uidErr == nil && uid > 0 {
				var permission models.ModulePermissionRecord
				result := tx.Where("user_id=? AND module=?", uid, "journal").Limit(1).Find(&permission)
				if result.Error != nil {
					return result.Error
				}
				if result.RowsAffected > 0 {
					canPost = permission.CanApprove
				} else if defaults := models.GetDefaultPermissions(role)["journal"]; defaults != nil {
					canPost = defaults.CanApprove
				}
			}
		}
		var err error
		chart, err = services.ReadManufacturingChart(tx, false)
		if err != nil {
			return err
		}
		if finance {
			return tx.Raw(productionProfit).Scan(&profit).Error
		}
		return nil
	})
	if err != nil {
		log.Printf("production overview: %v", err)
		c.JSON(500, gin.H{"error": "Gagal memuat data produksi"})
		return
	}
	c.JSON(200, gin.H{"data": gin.H{"products": products, "boms": boms, "orders": orders, "sales": sales, "profit": profit, "finance": finance, "edit": role != "director", "post": canPost, "coa_ready": chart.Ready, "coa_issues": chart.Issues}})
}

func (pc ProductionController) Write(action string) gin.HandlerFunc {
	return func(c *gin.Context) {
		user, err := utils.GetUserIDFromContext(c)
		if err != nil || user == 0 {
			c.AbortWithStatus(401)
			return
		}
		var id uint
		if action != "create" {
			v, err := strconv.ParseUint(c.Param("id"), 10, 32)
			if err != nil || v == 0 {
				c.AbortWithStatus(400)
				return
			}
			id = uint(v)
		}
		var req struct {
			models.ProductionRequest
			Kind string `json:"kind"`
		}
		if err := c.ShouldBindJSON(&req); err != nil {
			c.JSON(400, gin.H{"error": "Periksa isian produksi"})
			return
		}
		err = pc.DB.WithContext(c.Request.Context()).Transaction(func(tx *gorm.DB) error {
			switch action {
			case "classify":
				return services.ProductionClassify(tx, id, req.Kind)
			case "create":
				var createErr error
				id, createErr = services.CreateProduction(tx, req.ProductionRequest, user)
				return createErr
			default:
				return services.ProcessProduction(tx, id, action, req.ProductionRequest, user)
			}
		})
		if err != nil {
			msg := err.Error()
			var dbErr interface{ SQLState() string }
			if errors.As(err, &dbErr) || strings.Contains(msg, "SQLSTATE") {
				log.Printf("production %s: %v", action, err)
				msg = "Transaksi gagal atau sudah diproses. Muat ulang dan periksa data."
			}
			c.JSON(409, gin.H{"error": msg})
			return
		}
		c.JSON(200, gin.H{"data": gin.H{"id": id}})
	}
}

// Settings permissions are enforced by the settings route group.
func (pc ProductionController) Accounts(c *gin.Context) {
	db := pc.DB.WithContext(c.Request.Context())
	var setting models.Settings
	if err := db.Select("company_type").First(&setting).Error; err != nil || setting.CompanyType != models.CompanyTypeManufacturing {
		c.JSON(403, gin.H{"error": "COA_COMPANY"})
		return
	}
	if c.Request.Method == "PUT" {
		user, err := utils.GetUserIDFromContext(c)
		if err != nil || user == 0 {
			c.AbortWithStatus(401)
			return
		}
		var request services.UpdateManufacturingChart
		if err := c.ShouldBindJSON(&request); err != nil {
			c.JSON(400, gin.H{"error": "COA_INVALID"})
			return
		}
		if err := services.SaveManufacturingChart(db, user, request); err != nil {
			code := err.Error()
			switch code {
			case "COA_STALE", "COA_INVALID", "COA_BALANCE", "COA_COMPANY":
			default:
				log.Printf("production accounts: %v", err)
				code = "COA_FAILED"
			}
			c.JSON(409, gin.H{"error": code})
			return
		}
	}
	chart, err := services.ReadManufacturingChart(db, true)
	if err != nil {
		c.JSON(500, gin.H{"error": "COA_FAILED"})
		return
	}
	c.JSON(200, gin.H{"data": chart})
}
