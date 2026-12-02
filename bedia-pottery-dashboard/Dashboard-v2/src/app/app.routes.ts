import { inject } from '@angular/core';
import { CanActivateFn, Router, Routes } from '@angular/router';
import { authGuard } from './core/auth.guard';
import { unsavedChangesGuard } from './core/unsaved-changes.guard';

/** Old links (bookmarks, alerts) that asked the Bookings list for unpaid / failed / refunded bookings belong on Unpaid & failed. */
const paidOnly: CanActivateFn = (route) => {
  const pay = route.queryParamMap.get('paymentStatus');
  return pay && ['pending', 'failed', 'refunded'].includes(pay) ? inject(Router).createUrlTree(['/unpaid'], { queryParams: route.queryParams }) : true;
};

/** Legacy URL → new URL. Only the screens that existed in the legacy side menu (gallery, users and payments were disabled there). */
const LEGACY_REDIRECTS: Routes = Object.entries({
  'authentication/login': 'login',
  'dashboard/home': 'dashboard',
  'admin/bookings': 'bookings',
  'admin/blocked-times': 'block-slots',
  'admin/categories': 'categories',
  'admin/category-add': 'categories/new',
  'admin/workshops': 'workshops',
  'admin/workshop-add': 'workshops/new',
  'admin/termsAndConditions': 'terms',
  'admin/termsAndConditions-add': 'terms/new',
  'admin/faqs': 'faqs',
  'admin/faq-add': 'faqs/new',
  'admin/reviews': 'reviews',
  'admin/opening-hours': 'opening-hours',
  'admin/change-password': 'change-password',
}).map(([path, redirectTo]) => ({ path, pathMatch: 'full' as const, redirectTo }));

export const routes: Routes = [
  { path: 'login', title: 'Sign in · Bedia Pottery', loadComponent: () => import('./features/auth/login').then((m) => m.Login) },
  {
    path: '',
    canActivate: [authGuard],
    loadComponent: () => import('./layout/shell').then((m) => m.Shell),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
      { path: 'dashboard', title: 'Command center · Bedia Pottery', loadComponent: () => import('./features/command-center/command-center').then((m) => m.CommandCenter) },
      { path: 'bookings', title: 'Bookings · Bedia Pottery', canActivate: [paidOnly], runGuardsAndResolvers: 'paramsOrQueryParamsChange', loadComponent: () => import('./features/bookings/bookings-list').then((m) => m.BookingsList) },
      { path: 'unpaid', title: 'Unpaid & failed · Bedia Pottery', loadComponent: () => import('./features/bookings/unpaid-list').then((m) => m.UnpaidList) },
      { path: 'block-slots', title: 'Block slots · Bedia Pottery', loadComponent: () => import('./features/block-slots/block-slots').then((m) => m.BlockSlots) },
      { path: 'workshops', title: 'Workshops · Bedia Pottery', loadComponent: () => import('./features/workshops/workshops-list').then((m) => m.WorkshopsList) },
      { path: 'workshops/new', title: 'Add workshop · Bedia Pottery', canDeactivate: [unsavedChangesGuard], loadComponent: () => import('./features/workshops/workshop-form').then((m) => m.WorkshopForm) },
      { path: 'workshops/:id/edit', title: 'Edit workshop · Bedia Pottery', canDeactivate: [unsavedChangesGuard], loadComponent: () => import('./features/workshops/workshop-form').then((m) => m.WorkshopForm) },
      { path: 'workshops/:id', title: 'Workshop · Bedia Pottery', loadComponent: () => import('./features/workshops/workshop-detail').then((m) => m.WorkshopDetail) },
      { path: 'categories', title: 'Categories · Bedia Pottery', loadComponent: () => import('./features/categories/categories-list').then((m) => m.CategoriesList) },
      { path: 'categories/new', title: 'Add category · Bedia Pottery', canDeactivate: [unsavedChangesGuard], loadComponent: () => import('./features/categories/category-form').then((m) => m.CategoryForm) },
      { path: 'categories/:id/edit', title: 'Edit category · Bedia Pottery', canDeactivate: [unsavedChangesGuard], loadComponent: () => import('./features/categories/category-form').then((m) => m.CategoryForm) },
      { path: 'faqs', title: 'FAQs · Bedia Pottery', loadComponent: () => import('./features/faqs/faqs-list').then((m) => m.FaqsList) },
      { path: 'faqs/new', title: 'Add FAQ · Bedia Pottery', canDeactivate: [unsavedChangesGuard], loadComponent: () => import('./features/faqs/faq-form').then((m) => m.FaqForm) },
      { path: 'faqs/:id/edit', title: 'Edit FAQ · Bedia Pottery', canDeactivate: [unsavedChangesGuard], loadComponent: () => import('./features/faqs/faq-form').then((m) => m.FaqForm) },
      { path: 'terms', title: 'Terms & conditions · Bedia Pottery', loadComponent: () => import('./features/terms/terms-list').then((m) => m.TermsList) },
      { path: 'terms/new', title: 'Add terms & conditions · Bedia Pottery', canDeactivate: [unsavedChangesGuard], loadComponent: () => import('./features/terms/terms-form').then((m) => m.TermsForm) },
      { path: 'terms/:id/edit', title: 'Edit terms & conditions · Bedia Pottery', canDeactivate: [unsavedChangesGuard], loadComponent: () => import('./features/terms/terms-form').then((m) => m.TermsForm) },
      { path: 'opening-hours', title: 'Opening hours · Bedia Pottery', loadComponent: () => import('./features/opening-hours/opening-hours-list').then((m) => m.OpeningHoursList) },
      { path: 'opening-hours/new', title: 'Add opening hours · Bedia Pottery', canDeactivate: [unsavedChangesGuard], loadComponent: () => import('./features/opening-hours/opening-hours-form').then((m) => m.OpeningHoursForm) },
      { path: 'opening-hours/:id/edit', title: 'Edit opening hours · Bedia Pottery', canDeactivate: [unsavedChangesGuard], loadComponent: () => import('./features/opening-hours/opening-hours-form').then((m) => m.OpeningHoursForm) },
      { path: 'reviews', title: 'Reviews · Bedia Pottery', loadComponent: () => import('./features/reviews/reviews-list').then((m) => m.ReviewsList) },
      { path: 'change-password', title: 'Change password · Bedia Pottery', loadComponent: () => import('./features/account/change-password').then((m) => m.ChangePassword) },
    ],
  },
  // Bookmarks and links from the legacy dashboard (which lived under /admin/...) land on the matching new screen.
  ...LEGACY_REDIRECTS,
  { path: '**', redirectTo: '' },
];
