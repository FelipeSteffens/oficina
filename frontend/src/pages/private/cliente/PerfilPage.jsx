import { useState } from 'react';
import { KeyRound, LockKeyhole, Mail, Phone, ShieldCheck, UserRound } from 'lucide-react';
import PageHeader from '../../../components/ui/PageHeader.jsx';
import Card from '../../../components/ui/Card.jsx';
import Input from '../../../components/ui/Input.jsx';
import Button from '../../../components/ui/Button.jsx';
import Spinner from '../../../components/ui/Spinner.jsx';
import { useFetch } from '../../../hooks/useFetch.js';
import { clienteService } from '../../../services/clienteService.js';
import { useAuth } from '../../../contexts/AuthContext.jsx';
import { useToast } from '../../../contexts/ToastContext.jsx';
import { getErrorMessage } from '../../../services/api.js';
import { initials, maskPhone } from '../../../utils/formatters.js';
import { passwordError, phoneError } from '../../../utils/validation.js';

export default function PerfilPage() {
  const { data: perfil, loading, refetch } = useFetch(() => clienteService.getPerfil());
  const { updateUser } = useAuth();
  const toast = useToast();
  const [form, setForm] = useState(null);
  const [senhas, setSenhas] = useState({ senhaAtual: '', novaSenha: '', confirmarSenha: '' });
  const [saving, setSaving] = useState(false);

  const current = form || perfil || {};

  function set(key, value) {
    setForm((currentForm) => ({ ...(currentForm || perfil || {}), [key]: value }));
  }

  function setSenha(key, value) {
    setSenhas((currentSenhas) => ({ ...currentSenhas, [key]: value }));
  }

  async function submit(event) {
    event.preventDefault();

    if (!senhas.senhaAtual) {
      toast.warning('Confirme sua senha atual para salvar as alterações.');
      return;
    }
    const telefoneErro = phoneError(current.telefone);
    if (telefoneErro) {
      toast.warning(telefoneErro);
      return;
    }
    if (senhas.novaSenha) {
      const senhaErro = passwordError(senhas.novaSenha);
      if (senhaErro) {
        toast.warning(senhaErro);
        return;
      }
      if (senhas.novaSenha !== senhas.confirmarSenha) {
        toast.warning('A confirmação da nova senha não confere.');
        return;
      }
    }

    setSaving(true);
    try {
      const nome = String(current.nome || '').trim();
      await clienteService.updatePerfil({
        nome,
        nomeCompleto: nome,
        telefone: current.telefone,
        cpf: current.cpf,
        endereco: current.endereco,
        senhaAtual: senhas.senhaAtual,
        ...(senhas.novaSenha ? { novaSenha: senhas.novaSenha, confirmarSenha: senhas.confirmarSenha } : {}),
      });
      updateUser({ nome, email: current.email });
      toast.success('Perfil atualizado com sucesso!');
      setForm(null);
      setSenhas({ senhaAtual: '', novaSenha: '', confirmarSenha: '' });
      refetch();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  if (loading && !perfil) return <Spinner fullPage label="Carregando perfil..." />;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader eyebrow="Minha conta" title="Meu perfil" subtitle="Mantenha seus dados cadastrais atualizados com segurança." />

      <Card>
        <div className="mb-6 flex items-center gap-4 border-b border-surface-line pb-6">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-navy-900 font-display text-xl font-extrabold text-white">
            {initials(current.nome)}
          </div>
          <div className="min-w-0">
            <p className="truncate font-display text-lg font-bold text-navy-900">{current.nome || 'Seu nome'}</p>
            <p className="truncate text-sm text-ink-500">{current.email}</p>
          </div>
        </div>

        <form onSubmit={submit} className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Nome completo" name="nome" icon={UserRound} value={current.nome || ''}
              onChange={(e) => set('nome', e.target.value)} required autoComplete="name" />
            <Input label="E-mail" name="email" icon={Mail} type="email" value={current.email || ''} disabled
              hint="O e-mail não pode ser alterado por aqui." />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Telefone" name="telefone" icon={Phone} type="tel" inputMode="numeric" maxLength={15}
              value={current.telefone || ''}
              onChange={(e) => set('telefone', maskPhone(e.target.value))}
              placeholder="(11) 99999-0000" autoComplete="tel" />
            <Input label="CPF" name="cpf" value={current.cpf || ''} onChange={(e) => set('cpf', e.target.value)} inputMode="numeric" />
          </div>

          <Input label="Endereço" name="endereco" value={current.endereco || ''} onChange={(e) => set('endereco', e.target.value)} autoComplete="street-address" />

          <div className="rounded-2xl border border-surface-line bg-surface-soft/60 p-4">
            <div className="mb-4 flex items-start gap-3">
              <div className="rounded-xl bg-white p-2 text-brand-600 shadow-sm"><ShieldCheck size={18} /></div>
              <div>
                <p className="text-sm font-bold text-navy-900">Confirmação de segurança</p>
                <p className="mt-0.5 text-xs leading-relaxed text-ink-500">
                  Para alterar seus dados, confirme sua senha atual. Preencha a nova senha apenas se quiser trocá-la.
                </p>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Input label="Senha atual" name="senhaAtual" icon={LockKeyhole} type="password" value={senhas.senhaAtual}
                onChange={(e) => setSenha('senhaAtual', e.target.value)} placeholder="Obrigatória para salvar"
                required autoComplete="current-password" />
              <Input label="Nova senha (opcional)" name="novaSenha" icon={KeyRound} type="password" value={senhas.novaSenha}
                onChange={(e) => setSenha('novaSenha', e.target.value)} placeholder="Mínimo 8 caracteres"
                hint="Use letras e números." autoComplete="new-password" />
            </div>
            {senhas.novaSenha && (
              <Input className="mt-4" label="Confirmar nova senha" name="confirmarSenha" icon={KeyRound} type="password"
                value={senhas.confirmarSenha} onChange={(e) => setSenha('confirmarSenha', e.target.value)}
                autoComplete="new-password" />
            )}
          </div>

          <div className="flex justify-end pt-1">
            <Button type="submit" loading={saving} icon={ShieldCheck}>Salvar alterações</Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
