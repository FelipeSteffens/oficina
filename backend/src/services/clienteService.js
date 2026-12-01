import * as clienteRepository from '../repositories/clienteRepository.js';
import * as usuarioRepository from '../repositories/usuarioRepository.js';
import * as auditoriaRepository from '../repositories/auditoriaRepository.js';
import { hashPassword, comparePassword } from '../utils/password.js';
import { passwordError, phoneError } from '../utils/validation.js';
import { badRequest, conflict, notFound } from '../utils/AppError.js';

function requireCliente(context) {
  if (!context.clienteId) throw badRequest('Perfil sem cadastro de cliente.');
  return Number(context.clienteId);
}

export async function getPerfil(context) {
  const cliente = await clienteRepository.findById(requireCliente(context));
  if (!cliente) throw notFound('Perfil de cliente não encontrado.');
  const usuario = await usuarioRepository.findById(context.id);
  return {
    ...cliente,
    nome: usuario?.nome ?? cliente.nome_completo,
    ativo: usuario?.ativo ?? 1,
  };
}

export async function updatePerfil(data, context) {
  const clienteId = requireCliente(context);
  const cliente = await clienteRepository.findById(clienteId);
  if (!cliente) throw notFound('Perfil de cliente não encontrado.');

  // Toda alteração de dados exige a senha atual como confirmação de identidade.
  if (!data.senhaAtual) {
    throw badRequest('Confirme sua senha atual para salvar as alterações.');
  }
  const usuarioAtual = await usuarioRepository.findByIdSecure(context.id);
  if (!usuarioAtual || !(await comparePassword(data.senhaAtual, usuarioAtual.senha_hash))) {
    throw badRequest('Senha atual incorreta. Tente novamente.');
  }

  const clienteFields = {};
  if (data.nomeCompleto !== undefined) clienteFields.nome_completo = String(data.nomeCompleto).trim();
  if (data.cpf !== undefined) clienteFields.cpf = data.cpf || null;
  if (data.telefone !== undefined) {
    const telefoneErro = phoneError(data.telefone);
    if (telefoneErro) throw badRequest(telefoneErro);
    clienteFields.telefone = data.telefone;
  }
  if (data.endereco !== undefined) clienteFields.endereco = data.endereco || null;

  const usuarioFields = {};
  if (data.nome !== undefined || data.nomeCompleto !== undefined) {
    usuarioFields.nome = String(data.nome || data.nomeCompleto).trim();
  }
  if (data.email !== undefined) {
    const emailNorm = String(data.email).trim().toLowerCase();
    const existing = await usuarioRepository.findByEmail(emailNorm);
    if (existing && existing.id !== context.id) throw conflict('Este e-mail já está em uso.');
    usuarioFields.email = emailNorm;
    clienteFields.email = emailNorm;
  }

  const novaSenha = data.novaSenha ?? data.senha;
  if (novaSenha) {
    const senhaErro = passwordError(novaSenha);
    if (senhaErro) throw badRequest(senhaErro);
    if (data.confirmarSenha !== undefined && String(novaSenha) !== String(data.confirmarSenha)) {
      throw badRequest('A confirmação da nova senha não confere.');
    }
    usuarioFields.senha_hash = await hashPassword(novaSenha);
  }

  const updatedCliente = await clienteRepository.update(clienteId, clienteFields);
  const updatedUsuario = await usuarioRepository.update(context.id, usuarioFields);

  await auditoriaRepository.insert({
    usuarioId: context.id,
    oficinaId: null,
    acao: 'PERFIL_CLIENTE_ATUALIZADO',
    referencia: `cliente#${clienteId}`,
    detalhes: `Campos alterados: ${Object.keys({ ...clienteFields, ...usuarioFields }).join(', ')}.`,
  });

  return { ...updatedCliente, nome: updatedUsuario.nome, email: updatedUsuario.email };
}

export async function listAll() {
  return clienteRepository.listAll();
}
