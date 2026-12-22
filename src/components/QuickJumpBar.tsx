import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Command, CornerDownLeft, Search, Zap } from 'lucide-react';
import { NavSection } from './Sidebar';

export interface QuickJumpTarget {
  code: string;
  label: string;
  subtitle: string;
  section: NavSection;
  moduleId?: string;
}

interface QuickJumpBarProps {
  targets: QuickJumpTarget[];
  onSelectTarget: (target: QuickJumpTarget, filterQuery?: string) => void;
}

export const QuickJumpBar: React.FC<QuickJumpBarProps> = ({
  targets,
  onSelectTarget,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen(true);
        setTimeout(() => inputRef.current?.focus(), 20);
      } else if (
        e.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA' &&
        document.activeElement?.tagName !== 'SELECT'
      ) {
        e.preventDefault();
        setOpen(true);
        setTimeout(() => inputRef.current?.focus(), 20);
      } else if (e.key === 'Escape' && open) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open]);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return targets;
    return targets.filter(
      (t) =>
        t.code.toLowerCase().includes(q) ||
        t.label.toLowerCase().includes(q) ||
        t.subtitle.toLowerCase().includes(q),
    );
  }, [targets, query]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  const triggerJump = (target: QuickJumpTarget) => {
    setOpen(false);
    setQuery('');
    onSelectTarget(target);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((i) => Math.min(filtered.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const q = query.trim().toUpperCase();
      const exactCode = targets.find((t) => t.code.toUpperCase() === q);
      if (exactCode) {
        triggerJump(exactCode);
        return;
      }
      if (filtered[selectedIndex]) {
        triggerJump(filtered[selectedIndex]);
        return;
      }
      // Check if user typed a record ID prefix like BTH- / MCH- / RM- / INV-
      const prefixTarget = targets.find(
        (t) =>
          (q.startsWith('BTH') && t.code === 'BL') ||
          (q.startsWith('MCH') && t.code === 'MC') ||
          (q.startsWith('RM-') && t.code === 'RM') ||
          (q.startsWith('INV') && t.code === 'SL'),
      );
      if (prefixTarget) {
        setOpen(false);
        onSelectTarget(prefixTarget, query.trim());
        setQuery('');
      }
    }
  };

  return (
    <div ref={containerRef} className="relative flex-1 max-w-md">
      <div
        onClick={() => {
          setOpen(true);
          setTimeout(() => inputRef.current?.focus(), 20);
        }}
        className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200/70 border border-slate-200 cursor-text transition-colors"
      >
        <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Quick Jump: type code (BL, MC, RM, SL, VF) or ID..."
          className="w-full bg-transparent text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none"
        />
        <span className="hidden sm:inline-flex items-center gap-0.5 text-[10px] font-mono text-slate-500 bg-white px-1.5 py-0.5 rounded border border-slate-200 shrink-0">
          <Command className="w-2.5 h-2.5" />K
        </span>
      </div>

      {open && (
        <div className="absolute left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-2xl shadow-xl z-50 overflow-hidden">
          <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1 font-medium">
              <Zap className="w-3 h-3 text-indigo-500" />
              Quick Access Codes
            </span>
            <span className="font-mono text-[10px]">
              Alt+1..9 jump fields · Ctrl+Enter save
            </span>
          </div>

          <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 p-1.5">
            {filtered.length === 0 ? (
              <div className="px-3 py-4 text-xs text-slate-500 text-center">
                Press <kbd className="font-mono px-1 bg-slate-100 rounded">Enter</kbd> to
                search record IDs matching &quot;{query}&quot;
              </div>
            ) : (
              filtered.map((t, idx) => (
                <button
                  key={`${t.code}-${t.label}`}
                  type="button"
                  onClick={() => triggerJump(t)}
                  className={`w-full px-3 py-2 rounded-xl text-left flex items-center justify-between gap-3 transition-colors ${
                    idx === selectedIndex ? 'bg-indigo-50' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-md keep-dark bg-slate-900 text-white shrink-0">
                      {t.code}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-800 truncate">
                        {t.label}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {t.subtitle}
                      </div>
                    </div>
                  </div>
                  <CornerDownLeft className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
