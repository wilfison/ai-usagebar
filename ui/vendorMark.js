import {vendorIconName, vendorBrandColor, GENERIC_ICON} from '../lib/vendors.js';
import {extensionIcon} from './extensionIcon.js';

// Answers `vendorMark(id)`: a vendor's logo and brand colour as `{gicon,
// color}`, or with logos off the generic icon, in the text colour.
export function vendorMarks(controller, extensionPath) {
    return id => {
        const logos = controller.config.showVendorIcons;
        return {
            gicon: extensionIcon(extensionPath, logos ? vendorIconName(id) : GENERIC_ICON),
            color: logos ? vendorBrandColor(id) : null,
        };
    };
}
