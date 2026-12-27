package controllers

import (
	"app-sistem-akuntansi/models"
	"app-sistem-akuntansi/services"
	"app-sistem-akuntansi/utils"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"log"
	"strconv"
	"strings"
	"time"
)

func returnError(c *gin.Context, err error) {
	code := err.Error()
	switch code {
	case "PO_STATUS", "SPECIAL_PO", "DUPLICATE_RETURN", "INVALID_RETURN", "RETURN_LIMIT", "PO_JOURNAL", "ADVANCE_ACCOUNT", "nilai stok tersisa memerlukan penyesuaian pembulatan", "stok atau nilai persediaan tidak mencukupi":
	default:
		if strings.HasPrefix(code, "CLOSED_PERIOD:") {
			code = "CLOSED_PERIOD"
		} else {
			log.Printf("purchase return: %v", err)
			code = "RETURN_FAILED"
		}
	}
	c.JSON(409, gin.H{"error": code})
}
func (pc *PurchaseController) PurchaseReturns(c *gin.Context) {
	id, err := strconv.ParseUint(c.Param("id"), 10, 32)
	if err != nil || id == 0 {
		c.AbortWithStatus(400)
		return
	}
	po, ok := pc.getAccessiblePurchase(c, uint(id))
	if !ok {
		return
	}
	date, err := time.Parse("2006-01-02", c.DefaultQuery("date", time.Now().In(time.FixedZone("WIB", 25200)).Format("2006-01-02")))
	if err != nil {
		c.AbortWithStatus(400)
		return
	}
	view, err := services.PurchaseReturnOverview(pc.db, po, date)
	if err != nil {
		returnError(c, err)
		return
	}
	c.JSON(200, gin.H{"data": view})
}
func (pc *PurchaseController) ReturnPurchase(c *gin.Context) {
	id, err := strconv.ParseUint(c.Param("id"), 10, 32)
	if err != nil || id == 0 {
		c.AbortWithStatus(400)
		return
	}
	user, err := utils.GetUserIDFromContext(c)
	if err != nil || user == 0 {
		c.AbortWithStatus(401)
		return
	}
	var req models.ReturnRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(400, gin.H{"error": "INVALID_RETURN"})
		return
	}
	var ret *models.PurchaseReturn
	err = pc.db.WithContext(c.Request.Context()).Transaction(func(tx *gorm.DB) error {
		var e error
		ret, e = services.PostPurchaseReturn(tx, uint(id), user, req)
		return e
	})
	if err != nil {
		returnError(c, err)
		return
	}
	c.JSON(201, gin.H{"data": ret})
}
