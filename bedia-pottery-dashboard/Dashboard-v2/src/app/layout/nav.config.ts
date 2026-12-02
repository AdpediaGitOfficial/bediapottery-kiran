export interface NavItem {
  label: string;
  icon: string;
  path: string;
  /** Show the follow-up count (unpaid + failed bookings) beside the label. */
  badge?: 'followup';
}

export interface NavGroup {
  title: string;
  items: NavItem[];
}

// Same screens as the legacy side nav (Gallery is commented out there and its collection is empty), regrouped.
export const NAV_GROUPS: NavGroup[] = [
  { title: 'Overview', items: [{ label: 'Command center', icon: 'dashboard', path: 'dashboard' }] },
  {
    title: 'Operations',
    items: [
      { label: 'Bookings', icon: 'calendar', path: 'bookings' },
      { label: 'Unpaid & failed', icon: 'exclamation-circle', path: 'unpaid', badge: 'followup' },
      { label: 'Block slots', icon: 'stop', path: 'block-slots' },
    ],
  },
  {
    title: 'Catalog',
    items: [
      { label: 'Workshops', icon: 'schedule', path: 'workshops' },
      { label: 'Categories', icon: 'appstore', path: 'categories' },
    ],
  },
  {
    title: 'Content',
    items: [
      { label: 'FAQs', icon: 'question-circle', path: 'faqs' },
      { label: 'Terms & conditions', icon: 'file-text', path: 'terms' },
      { label: 'Reviews', icon: 'star', path: 'reviews' },
      { label: 'Opening hours', icon: 'clock-circle', path: 'opening-hours' },
    ],
  },
  { title: 'Account', items: [{ label: 'Change password', icon: 'lock', path: 'change-password' }] },
];
