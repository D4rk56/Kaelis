import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  LayoutDashboard,
  MessageSquarePlus,
  ScrollText,
  Search,
  Settings2,
  Sliders,
  Terminal,
} from 'lucide-react';

export type TabId = 'overview' | 'modules' | 'commands' | 'custom' | 'reports' | 'logs' | 'embed';

interface NavEntry {
  id: TabId;
  label: string;
  icon: React.ReactNode;
}

interface NavCategory {
  id: string;
  label: string;
  items: NavEntry[];
}

const CATEGORIES: NavCategory[] = [
  {
    id: 'general',
    label: 'Général',
    items: [
      { id: 'overview', label: 'Vue d’ensemble', icon: <LayoutDashboard size={16} /> },
      { id: 'modules', label: 'Modules & Paramètres', icon: <Settings2 size={16} /> },
    ],
  },
  {
    id: 'security',
    label: 'Sécurité',
    items: [
      { id: 'commands', label: 'Commandes', icon: <Sliders size={16} /> },
      { id: 'reports', label: 'Signalements & Tickets', icon: <AlertTriangle size={16} /> },
      { id: 'logs', label: 'Logs & Stats Staff', icon: <ScrollText size={16} /> },
    ],
  },
  {
    id: 'communication',
    label: 'Communication',
    items: [
      { id: 'custom', label: 'Perso & Snippets', icon: <Terminal size={16} /> },
      { id: 'embed', label: 'Constructeur d’Embed', icon: <MessageSquarePlus size={16} /> },
    ],
  },
];

interface ModuleSidebarProps {
  activeTab: TabId;
  guildName: string;
  demoMode?: boolean;
  onSelectTab: (tab: TabId) => void;
}

export function ModuleSidebar({
  activeTab,
  guildName,
  demoMode = false,
  onSelectTab,
}: ModuleSidebarProps) {
  const [search, setSearch] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const filteredCategories = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return CATEGORIES;
    return CATEGORIES.map((cat) => ({
      ...cat,
      items: cat.items.filter((item) => item.label.toLowerCase().includes(q)),
    })).filter((cat) => cat.items.length > 0);
  }, [search]);

  function toggleCategory(id: string) {
    setCollapsed((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  return (
    <aside className="w-60 shrink-0 bg-[#1c1e25] border-r border-white/[0.06] flex flex-col overflow-hidden">
      {/* Guild title & Search */}
      <div className="p-3 border-b border-white/[0.05] space-y-2.5">
        <div className="px-1">
          <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-slate-500">
            Serveur actif
          </p>
          <p className="text-sm font-bold text-white truncate">{guildName}</p>
        </div>

        <div className="relative">
          <Search
            size={14}
            className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher un module"
            className="w-full rounded-lg bg-[#14161b] border border-white/[0.06] pl-8 pr-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-sky-400/60 transition"
          />
        </div>
      </div>

      {/* Collapsible categories */}
      <nav className="flex-1 overflow-y-auto p-2.5 space-y-3">
        {filteredCategories.length === 0 ? (
          <p className="px-2 py-4 text-xs text-slate-500 text-center">
            Aucun module ne correspond à « {search} ».
          </p>
        ) : (
          filteredCategories.map((cat) => {
            const isCollapsed = Boolean(collapsed[cat.id]) && !search.trim();
            return (
              <div key={cat.id}>
                <button
                  type="button"
                  onClick={() => toggleCategory(cat.id)}
                  className="w-full flex items-center justify-between px-2 py-1 text-[10px] font-bold uppercase tracking-[0.09em] text-slate-500 hover:text-slate-300 transition cursor-pointer"
                >
                  <span>{cat.label}</span>
                  <ChevronDown
                    size={13}
                    className={`transition-transform ${isCollapsed ? '-rotate-90' : ''}`}
                  />
                </button>

                {!isCollapsed && (
                  <div className="mt-1 space-y-0.5">
                    {cat.items.map((item) => {
                      const isActive = activeTab === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => onSelectTab(item.id)}
                          className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] font-medium transition cursor-pointer ${
                            isActive
                              ? 'bg-[#272a34] text-sky-400 shadow-sm'
                              : 'text-slate-400 hover:bg-white/[0.04] hover:text-slate-200'
                          }`}
                        >
                          <span className={isActive ? 'text-sky-400' : 'text-slate-500'}>
                            {item.icon}
                          </span>
                          <span className="truncate">{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}
      </nav>

      {demoMode && (
        <div className="m-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] font-medium text-amber-200">
          Mode démo activé (authentifié).
        </div>
      )}
    </aside>
  );
}
