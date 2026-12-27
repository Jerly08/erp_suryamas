package routes

import (
	"app-sistem-akuntansi/controllers"
	"app-sistem-akuntansi/middleware"
	"app-sistem-akuntansi/services"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

// SetupSettingsRoutes registers all settings-related routes
func SetupSettingsRoutes(v1 *gin.RouterGroup, protected *gin.RouterGroup, db *gorm.DB, rbacMgr *middleware.RBACManager) {
	// Initialize settings service and controller
	settingsService := services.NewSettingsService(db)
	settingsController := controllers.NewSettingsController(settingsService)

	// Initialize tax account settings service and controller
	taxAccountService := services.NewTaxAccountService(db)
	coaService := services.NewCOAService(db)
	taxAccountController := controllers.NewTaxAccountController(taxAccountService, coaService)

	// Initialize enhanced tax account status controller
	taxAccountStatusController := controllers.NewTaxAccountStatusController(taxAccountService, coaService)

	// Public settings endpoint (read-only, all authenticated users)
	protected.GET("/settings/public", settingsController.GetPublicSettings)

	// Branding must be available before authentication so the login page can use it.
	branding := v1.Group("/branding")
	{
		branding.GET("/public", settingsController.GetPublicBranding)
		branding.GET("/logo", settingsController.GetPublicBrandingLogo)
		branding.GET("/icon", settingsController.GetPublicBrandingIcon)
		branding.GET("/manifest.webmanifest", settingsController.GetPublicBrandingManifest)
	}

	// Settings routes (admin only)
	settings := protected.Group("/settings")
	settings.Use(rbacMgr.AutoPermission("settings"))
	{
		// Main settings endpoints
		settings.GET("", settingsController.GetSettings)
		settings.PUT("", settingsController.UpdateSettings)

		// Specific settings endpoints
		settings.PUT("/company", settingsController.UpdateCompanyInfo)
		settings.PUT("/system", settingsController.UpdateSystemConfig)
		settings.POST("/company/logo", settingsController.UploadCompanyLogo)
		settings.POST("/company/icon", settingsController.UploadCompanyIcon)

		// Additional endpoints
		settings.POST("/reset", settingsController.ResetToDefaults)
		settings.GET("/validation-rules", settingsController.GetValidationRules)
		settings.GET("/history", settingsController.GetSettingsHistory)

		// Initialize COA (One-time setup)
		settings.POST("/initialize-coa", settingsController.InitializeCOA)
		chart := controllers.ProductionController{DB: db}
		settings.GET("/manufacturing-accounts", chart.Accounts)
		settings.PUT("/manufacturing-accounts", middleware.RoleRequired("admin", "finance", "finance_manager"), chart.Accounts)
	}

	// Tax Account Settings routes (admin and finance)
	taxSettings := protected.Group("/tax-accounts")
	taxSettings.Use(rbacMgr.AutoPermission("settings"))
	{
		// Get current active tax account settings
		taxSettings.GET("/current", taxAccountController.GetCurrentSettings)

		// AutoPermission("settings") is authoritative for all tax settings routes.
		taxSettings.GET("", taxAccountController.GetAllSettings)

		// Create new tax account settings
		taxSettings.POST("", taxAccountController.CreateSettings)

		// Update existing tax account settings
		taxSettings.PUT("/:id", taxAccountController.UpdateSettings)

		// Activate specific tax account settings
		taxSettings.POST("/:id/activate", taxAccountController.ActivateSettings)

		// Get available accounts for dropdowns
		taxSettings.GET("/accounts", taxAccountController.GetAvailableAccounts)

		// Validate account configuration
		taxSettings.POST("/validate", taxAccountController.ValidateAccountConfiguration)

		// Refresh cache
		taxSettings.POST("/refresh-cache", taxAccountController.RefreshCache)

		// Get account suggestions for setup wizard
		taxSettings.GET("/suggestions", taxAccountController.GetAccountSuggestions)

		// Enhanced status and validation endpoints
		taxSettings.GET("/status", taxAccountStatusController.GetStatus)
		taxSettings.GET("/validate", taxAccountStatusController.ValidateAccountSelection)
	}
}
