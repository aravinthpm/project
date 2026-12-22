import React, { useMemo, useState } from 'react';
import {
  MessageCircle,
  MessageSquare,
  Phone,
  Send,
  StickyNote,
} from 'lucide-react';
import { OperationalComment } from '../omd/types';

interface CommentCenterProps {
  comments: OperationalComment[];
  recordChoices?: { id: string; label: string; batchId?: string; vendorCode?: string }[];
  compact?: boolean;
  onPostComment: (payload: {
    recordId: string;
    batchId?: string;
    vendorCode?: string;
    channel: OperationalComment['channel'];
    message: string;
    severity: OperationalComment['severity'];
  }) => Promise<void>;
}

const CHANNEL_STYLE: Record<
  OperationalComment['channel'],
  { label: string; badge: string; Icon: React.FC<{ className?: string }> }
> = {
  Call: {
    label: 'Phone Call',
    badge: 'bg-sky-50 text-sky-700 border-sky-200',
    Icon: Phone,
  },
  WhatsApp: {
    label: 'WhatsApp',
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    Icon: MessageCircle,
  },
  Floor_Note: {
    label: 'Floor Note',
    badge: 'bg-amber-50 text-amber-800 border-amber-200',
    Icon: StickyNote,
  },
  Manager_Reply: {
    label: 'Manager',
    badge: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    Icon: MessageSquare,
  },
};

export const CommentCenter: React.FC<CommentCenterProps> = ({
  comments,
  recordChoices = [],
  compact = false,
  onPostComment,
}) => {
  const [filterChannel, setFilterChannel] = useState<'ALL' | OperationalComment['channel']>('ALL');
  const [selectedRecId, setSelectedRecId] = useState<string>(
    recordChoices[0]?.id ?? 'GENERAL',
  );
  const [channel, setChannel] = useState<OperationalComment['channel']>('Manager_Reply');
  const [severity, setSeverity] = useState<OperationalComment['severity']>('info');
  const [message, setMessage] = useState('');
  const [posting, setPosting] = useState(false);

  const visible = useMemo(() => {
    const list =
      filterChannel === 'ALL'
        ? comments
        : comments.filter((c) => c.channel === filterChannel);
    return compact ? list.slice(0, 6) : list.slice(0, 12);
  }, [comments, filterChannel, compact]);

  const handlePost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim()) return;
    const choice = recordChoices.find((r) => r.id === selectedRecId);
    setPosting(true);
    try {
      await onPostComment({
        recordId: choice?.id ?? (selectedRecId || 'GENERAL'),
        batchId: choice?.batchId,
        vendorCode: choice?.vendorCode,
        channel,
        message: message.trim(),
        severity,
      });
      setMessage('');
    } finally {
      setPosting(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden flex flex-col">
      <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-indigo-600" />
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
            Comment &amp; Vendor Check-in Center ({comments.length})
          </h3>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {(['ALL', 'Call', 'WhatsApp', 'Floor_Note', 'Manager_Reply'] as const).map(
            (ch) => (
              <button
                key={ch}
                type="button"
                onClick={() => setFilterChannel(ch)}
                className={`px-2 py-0.5 rounded-md text-[10px] font-medium border transition-colors ${
                  filterChannel === ch
                    ? 'keep-dark bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {ch === 'ALL' ? 'All' : CHANNEL_STYLE[ch].label}
              </button>
            ),
          )}
        </div>
      </div>

      {/* Quick Post Comment / Free-form Call or WhatsApp Note */}
      <form
        onSubmit={handlePost}
        className="p-3 bg-indigo-50/40 border-b border-slate-200 flex flex-wrap items-center gap-2"
      >
        {recordChoices.length > 0 && (
          <select
            value={selectedRecId}
            onChange={(e) => setSelectedRecId(e.target.value)}
            className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg max-w-[180px]"
          >
            <option value="GENERAL">General Note</option>
            {recordChoices.map((rc) => (
              <option key={rc.id} value={rc.id}>
                {rc.label}
              </option>
            ))}
          </select>
        )}
        <select
          value={channel}
          onChange={(e) =>
            setChannel(e.target.value as OperationalComment['channel'])
          }
          className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
        >
          <option value="Manager_Reply">Manager Note</option>
          <option value="Call">Phone Call</option>
          <option value="WhatsApp">WhatsApp Msg</option>
          <option value="Floor_Note">Floor Note</option>
        </select>
        <select
          value={severity}
          onChange={(e) =>
            setSeverity(e.target.value as OperationalComment['severity'])
          }
          className="px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
        >
          <option value="info">Update</option>
          <option value="warning">Delay / Issue</option>
          <option value="resolved">Cleared</option>
        </select>
        <input
          type="text"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Paste WhatsApp reply, log phone call note, or leave team comment..."
          className="flex-1 min-w-[200px] px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-500"
        />
        <button
          type="submit"
          disabled={posting || !message.trim()}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-40"
        >
          <Send className="w-3 h-3" />
          Post
        </button>
      </form>

      {/* Feed */}
      <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
        {visible.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-400">
            No call updates, WhatsApp notes, or comments yet.
          </div>
        ) : (
          visible.map((c) => {
            const meta = CHANNEL_STYLE[c.channel];
            const Icon = meta.Icon;
            return (
              <div
                key={c.id}
                className={`px-4 py-2.5 text-xs space-y-1 ${
                  c.severity === 'warning'
                    ? 'bg-rose-50/60'
                    : c.severity === 'resolved'
                      ? 'bg-emerald-50/40'
                      : 'bg-white'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${meta.badge}`}
                    >
                      <Icon className="w-2.5 h-2.5" />
                      {meta.label}
                    </span>
                    <span className="font-mono font-bold text-slate-800">
                      {c.recordId}
                    </span>
                    {c.phaseLabel && (
                      <span className="text-[11px] text-slate-500">
                        · {c.phaseLabel}
                      </span>
                    )}
                  </div>
                  <span className="font-mono text-[10px] text-slate-400">
                    {new Date(c.createdAt).toLocaleString('en-IN', {
                      day: '2-digit',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
                <p className="text-slate-700 leading-relaxed">{c.message}</p>
                <div className="text-[10px] text-slate-500">
                  Logged by <strong className="text-slate-700">{c.author}</strong> ({c.authorRole})
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
