import React from 'react';

function Bone({ className = '' }) {
  return (
    <div
      className={`animate-pulse rounded-xl bg-slate-200/80 dark:bg-slate-700/60 ${className}`}
    />
  );
}

export function RoomGridSkeleton({ count = 6 }) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="bg-white dark:bg-slate-800 rounded-3xl border border-slate-100 dark:border-slate-700/50 overflow-hidden shadow-sm"
        >
          <Bone className="h-64 w-full rounded-none" />
          <div className="p-6 space-y-4">
            <div className="flex gap-4">
              <Bone className="h-4 w-28" />
              <Bone className="h-4 w-28" />
            </div>
            <div className="space-y-2">
              <Bone className="h-4 w-full" />
              <Bone className="h-4 w-4/5" />
            </div>
            <div className="flex gap-2">
              <Bone className="h-6 w-20 rounded-full" />
              <Bone className="h-6 w-24 rounded-full" />
              <Bone className="h-6 w-16 rounded-full" />
            </div>
            <div className="pt-4 border-t border-slate-100 dark:border-slate-700/50 flex items-center justify-between">
              <div className="space-y-1.5">
                <Bone className="h-3 w-20" />
                <Bone className="h-7 w-32" />
              </div>
              <Bone className="h-10 w-28 rounded-xl" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function RoomDetailSkeleton() {
  return (
    <div className="min-h-[calc(100vh-4rem)] bg-slate-50 dark:bg-slate-900/50 py-8">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        <Bone className="h-5 w-40" />
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="lg:col-span-2 space-y-6">
            <Bone className="h-96 w-full rounded-3xl" />
            <div className="bg-white dark:bg-slate-800 rounded-3xl p-8 border border-slate-200 dark:border-slate-700 space-y-5">
              <Bone className="h-7 w-72" />
              <div className="flex gap-6">
                <Bone className="h-4 w-36" />
                <Bone className="h-4 w-24" />
              </div>
              <Bone className="h-20 w-full" />
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {Array.from({ length: 6 }).map((_, i) => (
                  <Bone key={i} className="h-10 w-full" />
                ))}
              </div>
            </div>
          </div>
          <div>
            <div className="bg-white dark:bg-slate-800 rounded-3xl p-6 border border-slate-200 dark:border-slate-700 space-y-4">
              <Bone className="h-9 w-44" />
              <Bone className="h-11 w-full" />
              <Bone className="h-11 w-full" />
              <Bone className="h-11 w-full" />
              <Bone className="h-28 w-full rounded-2xl" />
              <Bone className="h-12 w-full" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function ReservationListSkeleton({ count = 3 }) {
  return (
    <div className="space-y-4">
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-6 space-y-4"
        >
          <div className="flex flex-col md:flex-row justify-between gap-4">
            <div className="space-y-3 flex-1">
              <div className="flex items-center gap-3">
                <Bone className="h-5 w-28" />
                <Bone className="h-6 w-24 rounded-full" />
              </div>
              <div className="flex flex-wrap gap-3">
                <Bone className="h-4 w-44" />
                <Bone className="h-4 w-32" />
              </div>
            </div>
            <div className="flex flex-col items-start md:items-end gap-2">
              <Bone className="h-6 w-36" />
              <div className="flex gap-2">
                <Bone className="h-8 w-24" />
                <Bone className="h-8 w-24" />
              </div>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function TableSkeleton({ rows = 5, columns = 6 }) {
  return (
    <div className="bg-white dark:bg-slate-800 rounded-3xl border border-slate-200 dark:border-slate-700 overflow-hidden shadow-sm">
      <div className="bg-slate-50 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-700 px-6 py-4 grid gap-4" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
        {Array.from({ length: columns }).map((_, idx) => (
          <Bone key={idx} className="h-3.5 w-20" />
        ))}
      </div>
      <div className="divide-y divide-slate-100 dark:divide-slate-700/50">
        {Array.from({ length: rows }).map((_, rowIdx) => (
          <div
            key={rowIdx}
            className="px-6 py-4 grid gap-4 items-center"
            style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
          >
            {Array.from({ length: columns }).map((_, colIdx) => (
              <Bone
                key={colIdx}
                className={colIdx === 0 ? 'h-5 w-32' : colIdx === columns - 1 ? 'h-8 w-24 ml-auto' : 'h-4 w-24'}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function DashboardSkeleton() {
  return (
    <div className="min-h-[calc(100vh-4rem)] bg-slate-50 dark:bg-slate-900/50 py-8">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <div className="flex flex-col sm:flex-row justify-between gap-4">
          <div className="space-y-2">
            <Bone className="h-8 w-72" />
            <Bone className="h-4 w-80" />
          </div>
          <div className="flex gap-2">
            <Bone className="h-9 w-28" />
            <Bone className="h-9 w-28" />
            <Bone className="h-9 w-24" />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="bg-white dark:bg-slate-800 rounded-3xl p-6 border border-slate-200 dark:border-slate-700 space-y-4"
            >
              <div className="flex justify-between items-center">
                <Bone className="h-3.5 w-28" />
                <Bone className="h-10 w-10 rounded-2xl" />
              </div>
              <Bone className="h-9 w-36" />
              <Bone className="h-3.5 w-44" />
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          <div className="bg-white dark:bg-slate-800 rounded-3xl p-6 border border-slate-200 dark:border-slate-700 space-y-4">
            <Bone className="h-5 w-52" />
            <Bone className="h-12 w-full" />
            <Bone className="h-12 w-full" />
            <Bone className="h-12 w-full" />
          </div>
          <div className="bg-white dark:bg-slate-800 rounded-3xl p-6 border border-slate-200 dark:border-slate-700 space-y-4">
            <Bone className="h-5 w-56" />
            <Bone className="h-14 w-full" />
            <Bone className="h-14 w-full" />
          </div>
        </div>
      </div>
    </div>
  );
}

export function RecaudacionSkeleton() {
  return (
    <div className="space-y-8">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {Array.from({ length: 3 }).map((_, i) => (
          <div
            key={i}
            className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 p-6 space-y-3"
          >
            <div className="flex justify-between items-center">
              <Bone className="h-4 w-28" />
              <Bone className="h-9 w-9 rounded-lg" />
            </div>
            <Bone className="h-8 w-44" />
            <Bone className="h-3.5 w-36" />
            <Bone className="h-4 w-20" />
          </div>
        ))}
      </div>
      <TableSkeleton rows={5} columns={6} />
    </div>
  );
}
