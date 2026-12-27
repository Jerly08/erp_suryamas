CREATE INDEX IF NOT EXISTS idx_module_permission_user_module_active
ON module_permissions(user_id, module) WHERE deleted_at IS NULL;
