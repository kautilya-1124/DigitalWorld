export const modules = [['Overview', '◈'], ['Onboarding', '✓'], ['Store', '⌂'], ['Products', '▣'], ['Orders', '▤'], ['Shipping', '▥'], ['Inventory', '▦'], ['Analytics', '↗'], ['Payments', '₹'], ['Marketing', '◎'], ['Pricing', '≋'], ['Messages', '✉'], ['Assistant', '?'], ['Settings', '⚙'], ['Review', '◇']] as const;
export type DashboardSection = typeof modules[number][0];

export const accountActions = ['login', 'register', 'forgot-password', 'resend-verification', 'verify', 'reset'] as const;
export type AccountAction = typeof accountActions[number];
