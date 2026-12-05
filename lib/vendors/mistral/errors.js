// Mistral's own failure: a 403 means the key works but may not read billing
// usage, so it is worded as a missing permission, not a rejected key. Pure.

export const BILLING_PERMISSION = 'billing-permission';

export function billingPermissionText(_ = (s) => s) {
    // Translators: keep `see_org_inference_usage` verbatim: it is a permission name.
    return _('Mistral accepted the key but the account may not read billing usage. The organization needs the `see_org_inference_usage` permission; ask an admin to grant it.');
}

// The adapter's `errorTexts`, for both the error and the stale row.
export const ERROR_TEXTS = Object.freeze({
    [BILLING_PERMISSION]: (_e, _) => billingPermissionText(_),
});
