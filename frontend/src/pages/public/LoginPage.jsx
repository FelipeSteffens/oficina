import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, CarFront, CheckCircle2, Eye, EyeOff, LockKeyhole, Mail, ShieldCheck, Wrench } from 'lucide-react';
import Logo from '../../components/layout/Logo.jsx';
import Input from '../../components/ui/Input.jsx';
import Button from '../../components/ui/Button.jsx';
import { useAuth } from '../../contexts/AuthContext.jsx';
import { useToast } from '../../contexts/ToastContext.jsx';
import { getErrorMessage } from '../../services/api.js';

function homeFor(perfil) {
  if (perfil === 'cliente') return '/app/cliente';
  if (perfil === 'admin_geral') return '/app/admin';
  return '/app/oficina';
}

export default function LoginPage() {
  const [form, setForm] = useState({ email: '', senha: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const { login } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  async function submit(event) {
    event.preventDefault();
    setLoading(true);
    setError('');
    try {
      const user = await login(form.email.trim(), form.senha);
      toast.success(`Bem-vindo de volta, ${user.nome.split(' ')[0]}!`);
      navigate(location.state?.from || homeFor(user.perfil), { replace: true });
    } catch (err) {
      setError(getErrorMessage(err, 'Falha ao entrar. Verifique suas credenciais.'));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      {/* Formulário */}
      <div className="flex items-center justify-center bg-surface-soft px-4 py-12 sm:px-8">
        <div className="w-full max-w-md">
          <Link to="/" className="inline-block"><Logo size={42} /></Link>
          <h1 className="mt-8 font-display text-3xl font-extrabold text-navy-900">Acesse sua conta</h1>
          <p className="mt-2 text-sm text-ink-500">Entre com seu e-mail e senha para continuar.</p>

          {error && (
            <div className="mt-5 rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-medium text-red-700">{error}</div>
          )}

          <form onSubmit={submit} className="mt-7 space-y-4">
            <Input label="E-mail" name="email" type="email" icon={Mail} placeholder="voce@empresa.com" value={form.email}
              onChange={(e) => setForm((c) => ({ ...c, email: e.target.value }))} required autoComplete="email" />
            <div className="relative">
              <Input label="Senha" name="senha" type={showPassword ? 'text' : 'password'} icon={LockKeyhole} placeholder="••••••••"
                value={form.senha} onChange={(e) => setForm((c) => ({ ...c, senha: e.target.value }))} required autoComplete="current-password" />
              <button type="button" onClick={() => setShowPassword((v) => !v)} className="absolute right-3 top-[38px] text-ink-400 hover:text-ink-700" aria-label="Mostrar senha">
                {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
            <Button type="submit" size="lg" className="w-full" loading={loading} icon={ArrowRight}>Entrar</Button>
          </form>

          <p className="mt-6 text-center text-sm text-ink-500">
            Ainda não tem conta? <Link to="/cadastro" className="font-bold text-brand-600 hover:underline">Cadastre-se</Link>
          </p>

          <p className="mt-6 flex items-center justify-center gap-1.5 text-xs text-ink-400">
            <ShieldCheck size={14} /> Sua sessão é protegida e seus dados permanecem isolados.
          </p>
        </div>
      </div>

      {/* Painel institucional */}
      <div className="relative hidden overflow-hidden bg-navy-900 px-10 py-14 text-white lg:flex lg:flex-col lg:justify-center">
        <div className="absolute inset-0 bg-hero-glow opacity-70" />
        <div className="absolute inset-0 bg-grid-pattern bg-[size:40px_40px] opacity-20" />
        <div className="relative max-w-md">
          <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-xs font-bold text-brand-200">
            <ShieldCheck size={14} /> Plataforma multi-oficina
          </div>
          <h2 className="mt-5 font-display text-3xl font-extrabold leading-tight">
            Toda a operação da sua oficina em um só lugar.
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-white/60">
            Ordens de serviço, orçamentos, estoque e a garagem digital do cliente, com isolamento total entre oficinas.
          </p>

          <div className="mt-8 space-y-4">
            {[
              { icon: Wrench, title: 'Para oficinas', text: 'Gestão de OS, equipe, orçamentos e estoque.' },
              { icon: CarFront, title: 'Para clientes', text: 'Histórico digital, aprovações e agendamentos.' },
            ].map((item) => (
              <div key={item.title} className="flex gap-3 rounded-2xl border border-white/10 bg-white/5 p-4">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10 text-brand-200">
                  <item.icon size={18} />
                </div>
                <div>
                  <p className="text-sm font-bold text-white">{item.title}</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-white/55">{item.text}</p>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-8 flex items-center gap-2 text-xs text-white/40">
            <CheckCircle2 size={15} className="text-emerald-400" /> Acesso seguro por perfil, sem dados compartilhados.
          </div>
        </div>
      </div>
    </div>
  );
}
