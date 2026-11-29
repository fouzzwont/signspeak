import React, { useMemo, useState } from 'react';
import { Download, Search, Trash2 } from 'lucide-react';
import { clearUserHistory, deleteHistoryRecord } from '../services/firestoreService';
import type { RecognitionRecord } from '../types';

interface HistoryViewProps {
  records: RecognitionRecord[];
  loading: boolean;
  isAdmin: boolean;
  userId?: string | null;
  onGoToTranslator: () => void;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  records,
  loading,
  isAdmin,
  userId,
  onGoToTranslator,
}) => {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'letter' | 'phrase' | 'sentence'>('all');
  const [confidenceFilter, setConfidenceFilter] = useState<'all' | 'high' | 'standard'>('all');
  const [confirmClear, setConfirmClear] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [clearingAll, setClearingAll] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((rec) => {
      if (typeFilter !== 'all' && rec.entryType !== typeFilter) return false;
      if (confidenceFilter === 'high' && rec.confidenceScore < 85) return false;
      if (
        confidenceFilter === 'standard' &&
        (rec.confidenceScore < 70 || rec.confidenceScore >= 85)
      ) {
        return false;
      }
      if (q) {
        return (
          rec.recognizedGesture.toLowerCase().includes(q) ||
          rec.convertedText.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [records, search, typeFilter, confidenceFilter]);

  const lettersCount = useMemo(
    () => records.filter((r) => r.entryType === 'letter').length,
    [records]
  );
  const sentencesCount = useMemo(
    () => records.filter((r) => r.entryType === 'sentence' || r.entryType === 'phrase').length,
    [records]
  );

  const formatTimestamp = (ts: RecognitionRecord['timestamp']) => {
    if (!ts || typeof ts.toDate !== 'function') return 'Syncing...';
    return ts.toDate().toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  };

  const handleDelete = async (id: string) => {
    setBusyId(id);
    try {
      await deleteHistoryRecord(id);
    } finally {
      setBusyId(null);
    }
  };

  const handleClearAll = async () => {
    setClearingAll(true);
    try {
      const deletableIds = filtered.map((r) => r.id);
      await clearUserHistory(deletableIds);
      setConfirmClear(false);
    } finally {
      setClearingAll(false);
    }
  };

  const exportCsv = () => {
    const header = ['ID', 'Gesture', 'Converted Text', 'Type', 'Confidence (%)', 'Timestamp'];
    const rows = filtered.map((r) => [
      r.id,
      `"${r.recognizedGesture.replace(/"/g, '""')}"`,
      `"${r.convertedText.replace(/"/g, '""')}"`,
      r.entryType,
      r.confidenceScore.toFixed(1),
      `"${formatTimestamp(r.timestamp)}"`,
    ]);
    const csv = [header.join(','), ...rows.map((row) => row.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `signspeak-history-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Header & Summary */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Recognition History
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            {isAdmin
              ? 'Administrator view across all persisted sign events'
              : userId
                ? 'Signed-in account history synced in real time via Firestore'
                : 'Anonymous session history synced in real time via Firestore'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={exportCsv}
            disabled={filtered.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>

          {filtered.length > 0 && !confirmClear && (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-red-700 bg-white border border-red-200 hover:bg-red-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete Filtered History ({filtered.length})
            </button>
          )}
        </div>
      </div>

      {/* Inline Delete Confirmation */}
      {confirmClear && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="text-sm text-red-900">
            Permanently delete <span className="font-semibold">{filtered.length}</span>{' '}
            recognition record{filtered.length === 1 ? '' : 's'} from Firestore?
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirmClear(false)}
              className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleClearAll()}
              disabled={clearingAll}
              className="px-3.5 py-1.5 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded-lg cursor-pointer"
            >
              {clearingAll ? 'Deleting...' : 'Confirm Delete'}
            </button>
          </div>
        </div>
      )}

      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Total Saved Records</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {records.length}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Recognized Letters</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {lettersCount}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Phrases &amp; Sentences</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {sentencesCount}
          </div>
        </div>
      </div>

      {/* Filter Bar & Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search gesture or converted text..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(['all', 'letter', 'phrase', 'sentence'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setTypeFilter(tab)}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    typeFilter === tab
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab === 'all'
                    ? 'All'
                    : tab === 'letter'
                      ? 'Letters'
                      : tab === 'phrase'
                        ? 'Phrases'
                        : 'Sentences'}
                </button>
              ))}
            </div>

            <select
              aria-label="Filter by confidence"
              value={confidenceFilter}
              onChange={(e) =>
                setConfidenceFilter(e.target.value as 'all' | 'high' | 'standard')
              }
              className="bg-white border border-slate-200 rounded-lg px-3 py-1.5 text-xs text-slate-700"
            >
              <option value="all">All Confidence</option>
              <option value="high">High (&gt;= 85%)</option>
              <option value="standard">Standard (70–84%)</option>
            </select>
          </div>
        </div>

        {loading ? (
          <div className="divide-y divide-slate-100">
            {[0, 1, 2, 3].map((row) => (
              <div key={row} className="px-5 py-3.5 flex items-center justify-between animate-pulse">
                <div className="h-4 w-48 bg-slate-200 rounded" />
                <div className="h-4 w-24 bg-slate-100 rounded" />
              </div>
            ))}
          </div>
        ) : records.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <h2 className="text-base font-semibold text-slate-900">
              No recognition history recorded yet
            </h2>
            <p className="text-sm text-slate-500 max-w-md mx-auto">
              Perform any supported sign in the Live Translator or save a converted sentence to see
              real-time Firestore entries appear here.
            </p>
            <button
              type="button"
              onClick={onGoToTranslator}
              className="mt-2 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors cursor-pointer"
            >
              Open Live Translator
            </button>
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-medium text-slate-900">
              No records match your current filters
            </p>
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setTypeFilter('all');
                setConfidenceFilter('all');
              }}
              className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
            >
              Reset filters
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Gesture</th>
                  <th className="py-2.5 px-4">Converted Text</th>
                  <th className="py-2.5 px-4">Category</th>
                  <th className="py-2.5 px-4 text-right">Confidence</th>
                  <th className="py-2.5 px-4 text-right">Timestamp</th>
                  <th className="py-2.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((rec) => (
                  <tr key={rec.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-2.5 px-4 font-semibold text-slate-900 whitespace-nowrap">
                      {rec.recognizedGesture}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700 max-w-md break-words">
                      {rec.convertedText}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-500 capitalize whitespace-nowrap">
                      {rec.entryType}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs whitespace-nowrap">
                      <span
                        className={
                          rec.confidenceScore >= 85
                            ? 'text-emerald-700 font-medium'
                            : 'text-amber-700 font-medium'
                        }
                      >
                        {rec.confidenceScore.toFixed(1)}%
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs text-slate-500 whitespace-nowrap">
                      {formatTimestamp(rec.timestamp)}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => void handleDelete(rec.id)}
                        disabled={busyId === rec.id}
                        aria-label={`Delete ${rec.recognizedGesture} record`}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs text-slate-500 hover:text-red-700 disabled:opacity-40 rounded transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
