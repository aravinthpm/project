import React, { useState } from 'react';
import {
  ArrowRight,
  Building2,
  Database,
  Factory,
  Layers,
  LogOut,
  ShieldCheck,
  UserCheck,
  Users,
} from 'lucide-react';
import { COMPANIES, CompanyId, DEMO_USERS, DemoUser } from '../types/auth';

interface AuthGateProps {
  onLogin: (user: DemoUser) => void;
}

export const AuthLoginScreen: React.FC<AuthGateProps> = ({ onLogin }) => {
  const [selectedCompany, setSelectedCompany] = useState<CompanyId>('apex_precision');
  const users = DEMO_USERS.filter((u) => u.companyId === selectedCompany);

  return (
    <div className="keep-dark min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6">
      <div className="w-full max-w-4xl space-y-7">
        <div className="text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-indigo-600 flex items-center justify-center mx-auto shadow-lg shadow-indigo-500/20">
            <Database className="w-6 h-6 text-white" />
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
            Operational Markdown (.omd) Platform
          </h1>
          <p className="text-xs text-slate-500">
            by{' '}
            <a
              href="https://gaganlabs.co.in"
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-indigo-300 hover:text-indigo-200"
            >
              Gagan Labs
            </a>
          </p>
          <p className="text-sm text-slate-400 max-w-2xl mx-auto">
            Select a company workspace and demo account level. Start as{' '}
            <strong className="text-indigo-300">Admin</strong> for full setup, or test
            operator &amp; outlet isolation.
          </p>
        </div>

        {/* Company Selector */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-2xl mx-auto">
          {COMPANIES.map((comp) => {
            const active = comp.id === selectedCompany;
            const Icon = comp.id === 'apex_precision' ? Factory : Layers;
            return (
              <button
                key={comp.id}
                type="button"
                onClick={() => setSelectedCompany(comp.id)}
                className={`text-left p-4 rounded-2xl border transition-all flex items-center gap-3 ${
                  active
                    ? 'bg-indigo-600/20 border-indigo-400 text-white shadow-sm'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                }`}
              >
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    active ? 'bg-indigo-500 text-white' : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold truncate">{comp.name}</div>
                  <div className="text-[11px] text-slate-400 truncate">{comp.tagline}</div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Demo Accounts Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {users.map((user) => (
            <button
              key={user.id}
              type="button"
              onClick={() => onLogin(user)}
              className="group text-left bg-slate-900/90 hover:bg-slate-800/90 border border-slate-800 hover:border-indigo-500/60 rounded-2xl p-5 transition-all shadow-sm flex flex-col justify-between gap-4"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div
                      className={`w-10 h-10 rounded-xl ${user.badgeColor} flex items-center justify-center text-white font-semibold text-sm shadow-sm`}
                    >
                      {user.name
                        .split(' ')
                        .map((n) => n[0])
                        .join('')}
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-white group-hover:text-indigo-200 transition-colors">
                        {user.name}
                      </div>
                      <div className="text-xs text-slate-400">{user.title}</div>
                    </div>
                  </div>
                  <span className="font-mono text-[11px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
                    {user.role}
                  </span>
                </div>

                <p className="text-xs text-slate-400 leading-relaxed">
                  {user.description}
                </p>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-800/80 text-xs">
                <span className="inline-flex items-center gap-1.5 text-slate-400">
                  <Building2 className="w-3.5 h-3.5 text-slate-500" />
                  {user.outletName}
                </span>
                <span className="inline-flex items-center gap-1 font-medium text-indigo-400 group-hover:translate-x-0.5 transition-transform">
                  Sign in
                  <ArrowRight className="w-3.5 h-3.5" />
                </span>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

interface AccountSwitcherButtonProps {
  currentUser: DemoUser;
  onSwitchUser: (user: DemoUser) => void;
  onSignOut: () => void;
}

export const AccountSwitcherButton: React.FC<AccountSwitcherButtonProps> = ({
  currentUser,
  onSwitchUser,
  onSignOut,
}) => {
  const [open, setOpen] = React.useState(false);
  const ref = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((p) => !p)}
        className="inline-flex items-center gap-2.5 px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200/80 border border-slate-200 transition-colors"
        title="Switch demo account or company"
      >
        <div
          className={`w-7 h-7 rounded-lg ${currentUser.badgeColor} text-white flex items-center justify-center text-xs font-semibold`}
        >
          {currentUser.name
            .split(' ')
            .map((n) => n[0])
            .join('')}
        </div>
        <div className="text-left hidden sm:block">
          <div className="text-xs font-semibold text-slate-800 leading-tight">
            {currentUser.name}
          </div>
          <div className="text-[10px] font-mono text-slate-500 leading-tight">
            {currentUser.role} · {currentUser.outletId}
          </div>
        </div>
        {currentUser.canConfigureSystem ? (
          <ShieldCheck className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
        ) : (
          <UserCheck className="w-3.5 h-3.5 text-slate-500 shrink-0" />
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-84 bg-white rounded-2xl border border-slate-200 shadow-xl z-50 overflow-hidden">
          <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <Users className="w-3.5 h-3.5 text-indigo-600" />
              Switch Company / Demo Level
            </span>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onSignOut();
              }}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-600 hover:text-rose-700"
            >
              <LogOut className="w-3 h-3" />
              Login Screen
            </button>
          </div>

          <div className="p-2 max-h-96 overflow-y-auto space-y-3">
            {COMPANIES.map((comp) => {
              const compUsers = DEMO_USERS.filter((u) => u.companyId === comp.id);
              return (
                <div key={comp.id} className="space-y-1">
                  <div className="px-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    {comp.name}
                  </div>
                  {compUsers.map((u) => {
                    const active = u.id === currentUser.id;
                    return (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() => {
                          onSwitchUser(u);
                          setOpen(false);
                        }}
                        className={`w-full text-left px-3 py-2 rounded-xl flex items-center justify-between gap-2 transition-colors ${
                          active
                            ? 'bg-indigo-50 border border-indigo-200'
                            : 'hover:bg-slate-50 border border-transparent'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className={`w-7 h-7 rounded-lg ${u.badgeColor} text-white flex items-center justify-center text-[11px] font-semibold shrink-0`}
                          >
                            {u.name
                              .split(' ')
                              .map((n) => n[0])
                              .join('')}
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-800 truncate">
                              {u.name}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">
                              {u.title} ({u.outletId})
                            </div>
                          </div>
                        </div>
                        <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 shrink-0">
                          {u.role}
                        </span>
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
