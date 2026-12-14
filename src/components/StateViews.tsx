import React from 'react';
import {AlertCircle, RefreshCw} from 'lucide-react';

export const TableSkeleton: React.FC<{rows?: number}> = ({rows = 5}) => (
  <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
    <div className="divide-y divide-slate-100">
      {Array.from({length: rows}).map((_, idx) => (
        <div key={idx} className="px-5 py-4 flex items-center justify-between gap-4 animate-pulse">
          <div className="space-y-2 flex-1">
            <div className="h-4 bg-slate-200 rounded w-1/3" />
            <div className="h-3 bg-slate-100 rounded w-1/2" />
          </div>
          <div className="h-8 w-20 bg-slate-100 rounded-lg shrink-0" />
        </div>
      ))}
    </div>
  </div>
);

interface EmptyStateProps {
  icon: React.ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  actionLabel,
  onAction,
}) => (
  <div className="bg-white rounded-2xl border border-slate-200 px-6 py-12 text-center flex flex-col items-center justify-center">
    <div className="w-12 h-12 rounded-2xl bg-teal-50 text-teal-600 flex items-center justify-center mb-4">
      {icon}
    </div>
    <h3 className="text-base font-semibold text-slate-900">{title}</h3>
    <p className="text-sm text-slate-500 mt-1.5 max-w-md leading-relaxed">
      {description}
    </p>
    {actionLabel && onAction && (
      <button
        type="button"
        onClick={onAction}
        className="mt-5 min-h-[44px] px-5 py-2.5 rounded-xl bg-teal-600 text-white text-sm font-medium hover:bg-teal-700 transition-colors whitespace-nowrap"
      >
        {actionLabel}
      </button>
    )}
  </div>
);

interface ErrorBannerProps {
  message: string;
  onRetry?: () => void;
}

export const ErrorBanner: React.FC<ErrorBannerProps> = ({message, onRetry}) => (
  <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3.5 flex items-center justify-between gap-3 text-rose-800">
    <div className="flex items-center gap-2.5 text-sm">
      <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
      <span>{message}</span>
    </div>
    {onRetry && (
      <button
        type="button"
        onClick={onRetry}
        className="min-h-[40px] px-3 py-1.5 rounded-lg bg-white border border-rose-200 text-xs font-medium text-rose-700 hover:bg-rose-100 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
      >
        <RefreshCw className="w-3.5 h-3.5" />
        <span>إعادة المحاولة</span>
      </button>
    )}
  </div>
);
