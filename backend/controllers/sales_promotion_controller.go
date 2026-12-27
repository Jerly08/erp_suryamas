package controllers

import (
	"app-sistem-akuntansi/models"
	"app-sistem-akuntansi/services"
	"app-sistem-akuntansi/utils"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
)

// SalesPromotionController exposes the local promotion catalogue used by the
// sales demo. It deliberately has no Accurate dependency.
type SalesPromotionController struct {
	service *services.SalesPromotionService
}

func NewSalesPromotionController(service *services.SalesPromotionService) *SalesPromotionController {
	return &SalesPromotionController{service: service}
}

func (c *SalesPromotionController) List(ctx *gin.Context) {
	filter := models.SalesPromotionFilter{ActiveOnly: strings.EqualFold(ctx.Query("active_only"), "true")}
	if raw := strings.TrimSpace(ctx.Query("active_on")); raw != "" {
		date, err := time.Parse("2006-01-02", raw)
		if err != nil {
			utils.SendValidationError(ctx, "Tanggal promo tidak valid", map[string]string{"active_on": "Gunakan format YYYY-MM-DD"})
			return
		}
		filter.ActiveOn = &date
	}
	promotions, err := c.service.ListPromotions(filter)
	if err != nil {
		utils.SendInternalError(ctx, "Gagal memuat sales promotion", err.Error())
		return
	}
	utils.SendSuccess(ctx, "Sales promotion berhasil dimuat", promotions)
}

func (c *SalesPromotionController) Create(ctx *gin.Context) {
	var request models.SalesPromotionUpsertRequest
	if err := ctx.ShouldBindJSON(&request); err != nil {
		utils.SendValidationError(ctx, "Data sales promotion tidak valid", utils.FormatValidationError(err))
		return
	}
	userID, ok := ctx.Get("user_id")
	if !ok {
		utils.SendUnauthorized(ctx, "User authentication required")
		return
	}
	creatorID, ok := userID.(uint)
	if !ok {
		utils.SendUnauthorized(ctx, "Invalid user authentication")
		return
	}
	promotion, err := c.service.CreatePromotion(request, creatorID)
	if err != nil {
		utils.SendBusinessRuleError(ctx, "Gagal membuat sales promotion", map[string]interface{}{"details": err.Error()})
		return
	}
	utils.SendCreated(ctx, "Sales promotion berhasil dibuat", promotion)
}

func (c *SalesPromotionController) Update(ctx *gin.Context) {
	id, ok := promotionIDFromParam(ctx)
	if !ok {
		return
	}
	var request models.SalesPromotionUpsertRequest
	if err := ctx.ShouldBindJSON(&request); err != nil {
		utils.SendValidationError(ctx, "Data sales promotion tidak valid", utils.FormatValidationError(err))
		return
	}
	promotion, err := c.service.UpdatePromotion(id, request)
	if err != nil {
		utils.SendBusinessRuleError(ctx, "Gagal memperbarui sales promotion", map[string]interface{}{"details": err.Error()})
		return
	}
	utils.SendSuccess(ctx, "Sales promotion berhasil diperbarui", promotion)
}

func (c *SalesPromotionController) Delete(ctx *gin.Context) {
	id, ok := promotionIDFromParam(ctx)
	if !ok {
		return
	}
	if err := c.service.DeletePromotion(id); err != nil {
		utils.SendBusinessRuleError(ctx, "Gagal menghapus sales promotion", map[string]interface{}{"details": err.Error()})
		return
	}
	utils.SendSuccess(ctx, "Sales promotion berhasil dihapus", nil)
}

func (c *SalesPromotionController) Preview(ctx *gin.Context) {
	var request models.SalesPromotionPreviewRequest
	if err := ctx.ShouldBindJSON(&request); err != nil {
		utils.SendValidationError(ctx, "Data preview promo tidak valid", utils.FormatValidationError(err))
		return
	}
	preview, err := c.service.PreviewActivePromotions(request)
	if err != nil {
		utils.SendBusinessRuleError(ctx, "Promo tidak dapat dihitung", map[string]interface{}{"details": err.Error()})
		return
	}
	utils.SendSuccess(ctx, "Preview promo berhasil dihitung", preview)
}

func promotionIDFromParam(ctx *gin.Context) (uint, bool) {
	id, err := strconv.ParseUint(ctx.Param("id"), 10, 32)
	if err != nil || id == 0 {
		utils.SendValidationError(ctx, "ID sales promotion tidak valid", map[string]string{"id": "ID harus berupa angka positif"})
		return 0, false
	}
	return uint(id), true
}
