import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { ApplicationConfig, provideZoneChangeDetection } from '@angular/core';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { provideNzConfig } from 'ng-zorro-antd/core/config';
import { en_US, provideNzI18n } from 'ng-zorro-antd/i18n';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import {
  ExclamationCircleOutline, ArrowRightOutline, PlusOutline, EditOutline, DeleteOutline, ArrowLeftOutline, UploadOutline, PictureOutline,
  CloseOutline, CheckOutline, CopyOutline, PhoneOutline, WhatsAppOutline, InfoCircleFill, ExclamationCircleFill, ToolOutline, ArrowDownOutline,
  ArrowUpOutline,
  CalendarOutline,
  CheckCircleFill,
  ClockCircleOutline,
  CloseCircleFill,
  DashboardOutline,
  EyeInvisibleOutline,
  EyeOutline,
  FileTextOutline,
  LockOutline,
  LogoutOutline,
  MailOutline,
  MenuFoldOutline,
  MenuUnfoldOutline,
  QuestionCircleOutline,
  ReloadOutline,
  ScheduleOutline,
  SearchOutline,
  StarOutline,
  StopOutline,
  TeamOutline,
  UserOutline,
  AppstoreOutline,
  WalletOutline,
  ShoppingOutline,
} from '@ant-design/icons-angular/icons';
import { apiInterceptor } from './core/api.interceptor';
import { routes } from './app.routes';

const icons = [
  ArrowRightOutline, PlusOutline, EditOutline, DeleteOutline, ArrowLeftOutline, UploadOutline, PictureOutline,
  CloseOutline, CheckOutline, CopyOutline, PhoneOutline, WhatsAppOutline, InfoCircleFill, ExclamationCircleFill, ToolOutline, ArrowDownOutline, ArrowUpOutline, CalendarOutline, CheckCircleFill, ClockCircleOutline, CloseCircleFill,
  DashboardOutline, EyeInvisibleOutline, EyeOutline, FileTextOutline, LockOutline, LogoutOutline,
  MailOutline, MenuFoldOutline, MenuUnfoldOutline, QuestionCircleOutline, ReloadOutline, ScheduleOutline,
  SearchOutline, StarOutline, StopOutline, TeamOutline, UserOutline, AppstoreOutline, WalletOutline,
  ShoppingOutline, ExclamationCircleOutline,
];

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideRouter(routes, withComponentInputBinding()),
    provideHttpClient(withInterceptors([apiInterceptor])),
    provideAnimationsAsync(),
    provideNzI18n(en_US),
    provideNzIcons(icons),
    provideNzConfig({ theme: { primaryColor: '#08463d' } }),
  ],
};
