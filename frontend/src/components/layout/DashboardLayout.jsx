import { useEffect, useRef, useState } from 'react';
import { Outlet, useNavigate } from 'react-router-dom';
import {
  Activity, Bell, CalendarDays, CheckCheck, ChevronDown, ChevronRight, FileText,
  LogOut, Menu, Moon, Package, Sun, UserRound,
} from 'lucide-react';
import Sidebar from './Sidebar.jsx';
import { useAuth } from '../../contexts/AuthContext.jsx';
import { useToast } from '../../contexts/ToastContext.jsx';
import { useTheme } from '../../contexts/ThemeContext.jsx';
import { dashboardService } from '../../services/dashboardService.js';
import { PERFIS } from '../../utils/constants.js';
import { formatCurrency, formatDate, formatPlate, formatTime, initials } from '../../utils/formatters.js';

const TONE_DOT = {
  amber: 'bg-amber-500',
  blue: 'bg-blue-500',
  emerald: 'bg-emerald-500',
  red: 'bg-red-500',
  slate: 'bg-slate-400',
};

function buildNotifications(perfil, data) {
  if (!data) return [];
  const items = [];

  if (perfil === 'cliente') {
    (data.orcamentos || [])
      .filter((orcamento) => orcamento.status === 'pendente')
      .forEach((orcamento) => items.push({
        id: `orc-${orcamento.id}`,
        icon: FileText,
        tone: 'amber',
        title: 'Orçamento aguardando sua aprovação',
        description: `${formatPlate(orcamento.placa)} · ${formatCurrency(orcamento.valor_total)}`,
        to: '/app/cliente/orcamentos',
      }));
    (data.agendamentos || []).forEach((agendamento) => items.push({
      id: `ag-${agendamento.id}`,
      icon: CalendarDays,
      tone: 'blue',
      title: 'Agendamento na agenda',
      description: `${formatPlate(agendamento.placa)} · ${formatDate(agendamento.data_agendamento)} às ${formatTime(agendamento.horario)}`,
      to: '/app/cliente/agendamentos',
    }));
    return items;
  }

  if (perfil === 'admin_geral') {
    (data.oficinas || []).filter((oficina) => !oficina.ativa).forEach((oficina) => items.push({
      id: `of-${oficina.id}`,
      icon: Activity,
      tone: 'red',
      title: 'Oficina inativa',
      description: oficina.nome,
      to: '/app/admin/oficinas',
    }));
    (data.atividadeRecente || []).slice(0, 6).forEach((log) => items.push({
      id: `log-${log.id}`,
      icon: Activity,
      tone: 'slate',
      title: String(log.acao || '').replaceAll('_', ' ').toLowerCase(),
      description: [log.oficina_nome, log.referencia].filter(Boolean).join(' · ') || log.detalhes || 'Atividade registrada',
      to: '/app/admin',
    }));
    return items;
  }

  (data.orcamentosPendentes || []).forEach((orcamento) => items.push({
    id: `orc-${orcamento.id}`,
    icon: FileText,
    tone: 'amber',
    title: 'Orçamento aguardando resposta',
    description: `${formatPlate(orcamento.placa)} · ${formatCurrency(orcamento.valor_total)}`,
    to: '/app/oficina/orcamentos',
  }));
  (data.proximosAgendamentos || []).forEach((agendamento) => items.push({
    id: `ag-${agendamento.id}`,
    icon: CalendarDays,
    tone: 'blue',
    title: 'Agendamento na agenda',
    description: `${formatPlate(agendamento.placa)} · ${formatDate(agendamento.data_agendamento)} às ${formatTime(agendamento.horario)}`,
    to: '/app/oficina/agendamentos',
  }));
  if (Number(data.kpis?.estoque_baixo) > 0) {
    items.push({
      id: 'estoque',
      icon: Package,
      tone: 'red',
      title: 'Itens com estoque baixo',
      description: `${data.kpis.estoque_baixo} item(ns) precisam de reposição`,
      to: '/app/oficina/estoque',
    });
  }
  return items;
}

export default function DashboardLayout() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [notifLoading, setNotifLoading] = useState(false);
  const [notifSeen, setNotifSeen] = useState(false);
  const notifRequest = useRef(0);
  const { user, logout } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const toast = useToast();
  const navigate = useNavigate();

  useEffect(() => {
    if (!notifOpen) return undefined;
    const requestId = notifRequest.current + 1;
    notifRequest.current = requestId;
    let cancelled = false;
    setNotifLoading(true);

    const fetcher = user?.perfil === 'cliente'
      ? dashboardService.cliente
      : user?.perfil === 'admin_geral'
        ? dashboardService.global
        : dashboardService.oficina;

    fetcher()
      .then((data) => {
        if (cancelled || notifRequest.current !== requestId) return;
        setNotifications(buildNotifications(user?.perfil, data));
      })
      .catch(() => {
        if (!cancelled) setNotifications([]);
      })
      .finally(() => {
        if (!cancelled && notifRequest.current === requestId) setNotifLoading(false);
      });

    return () => { cancelled = true; };
  }, [notifOpen, user?.perfil]);

  function handleLogout() {
    logout();
    toast.info('Sessão encerrada com segurança.');
    navigate('/login', { replace: true });
  }

  function openNotification(item) {
    setNotifOpen(false);
    setNotifSeen(true);
    if (item?.to) navigate(item.to);
  }

  return (
    <div className="min-h-screen bg-surface-soft">
      <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />

      <div className="lg:pl-72">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-surface-line bg-white/90 px-4 backdrop-blur-xl sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="rounded-lg p-2 text-navy-900 hover:bg-surface-soft lg:hidden"
              aria-label="Abrir menu"
            >
              <Menu size={22} />
            </button>
            <div className="hidden sm:block">
              <p className="text-sm font-bold text-navy-900">Olá, {user?.nome?.split(' ')[0]} 👋</p>
              <p className="text-xs text-ink-500">Acompanhe a operação em tempo real</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <span className="hidden rounded-full bg-brand-50 px-3 py-1.5 text-xs font-bold text-brand-600 sm:inline">
              {PERFIS[user?.perfil]}
            </span>

            <button
              type="button"
              onClick={toggleTheme}
              className="rounded-lg p-2 text-ink-500 transition hover:bg-surface-soft"
              aria-label={isDark ? 'Ativar modo claro' : 'Ativar modo noturno'}
              title={isDark ? 'Modo claro' : 'Modo noturno'}
            >
              {isDark ? <Sun size={19} /> : <Moon size={19} />}
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => { setNotifOpen((value) => !value); setMenuOpen(false); setNotifSeen(true); }}
                className="relative rounded-lg p-2 text-ink-500 transition hover:bg-surface-soft"
                aria-label="Notificações"
                aria-expanded={notifOpen}
              >
                <Bell size={19} />
                {!notifSeen && <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-red-500 ring-2 ring-white" />}
              </button>

              {notifOpen && (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setNotifOpen(false)} />
                  <div className="absolute right-0 z-20 mt-2 w-[340px] max-w-[calc(100vw-2rem)] animate-fade-up overflow-hidden rounded-xl border border-surface-line bg-white shadow-lift">
                    <div className="flex items-center justify-between border-b border-surface-line px-4 py-3">
                      <p className="text-sm font-bold text-navy-900">Notificações</p>
                      <button
                        type="button"
                        onClick={() => setNotifSeen(true)}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand-600 hover:underline"
                      >
                        <CheckCheck size={13} /> Marcar como lidas
                      </button>
                    </div>

                    <div className="max-h-[360px] overflow-y-auto">
                      {notifLoading ? (
                        <p className="px-4 py-8 text-center text-sm text-ink-500">Carregando notificações...</p>
                      ) : notifications.length ? (
                        notifications.map((item) => {
                          const Icon = item.icon || Bell;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => openNotification(item)}
                              className="flex w-full items-start gap-3 border-b border-surface-line px-4 py-3 text-left transition last:border-0 hover:bg-surface-soft"
                            >
                              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
                                <Icon size={16} />
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="flex items-center gap-2">
                                  <span className="truncate text-sm font-semibold capitalize text-navy-900">{item.title}</span>
                                  <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${TONE_DOT[item.tone] || TONE_DOT.slate}`} />
                                </span>
                                <span className="mt-0.5 block truncate text-xs text-ink-500">{item.description}</span>
                              </span>
                              <ChevronRight size={15} className="mt-1 shrink-0 text-ink-400" />
                            </button>
                          );
                        })
                      ) : (
                        <div className="px-4 py-8 text-center">
                          <p className="text-sm font-semibold text-navy-900">Tudo em dia</p>
                          <p className="mt-1 text-xs text-ink-500">Nenhuma notificação no momento.</p>
                        </div>
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>

            <div className="relative">
              <button
                type="button"
                onClick={() => { setMenuOpen((value) => !value); setNotifOpen(false); }}
                className="flex items-center gap-2 rounded-xl border border-surface-line bg-white py-1.5 pl-1.5 pr-2.5 text-sm font-semibold text-navy-900 transition hover:border-brand-500"
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-navy-900 text-xs font-bold text-white">
                  {initials(user?.nome)}
                </span>
                <ChevronDown size={15} className="text-ink-400" />
              </button>

              {menuOpen && (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setMenuOpen(false)} />
                  <div className="absolute right-0 z-20 mt-2 w-60 animate-fade-up overflow-hidden rounded-xl border border-surface-line bg-white shadow-lift">
                    <div className="border-b border-surface-line px-4 py-3">
                      <p className="truncate text-sm font-bold text-navy-900">{user?.nome}</p>
                      <p className="truncate text-xs text-ink-500">{user?.email}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => { setMenuOpen(false); navigate(user?.perfil === 'cliente' ? '/app/cliente/perfil' : '/app'); }}
                      className="flex w-full items-center gap-2.5 px-4 py-2.5 text-sm text-ink-700 hover:bg-surface-soft"
                    >
                      <UserRound size={16} /> Minha conta
                    </button>
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="flex w-full items-center gap-2.5 border-t border-surface-line px-4 py-2.5 text-sm font-semibold text-red-600 hover:bg-red-50"
                    >
                      <LogOut size={16} /> Sair
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-[1500px] px-4 py-6 sm:px-6 lg:py-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
