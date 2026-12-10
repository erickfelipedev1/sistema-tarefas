export type TaskStatus = "todo" | "doing" | "dependency" | "approval" | "done" | "cancelled";

export type RepeatRule = "none" | "daily" | "weekly" | "monthly";

export interface Task {
  id: string;
  title: string;
  description: string | null;
  // A descrição formatada (migration 0075): HTML limpo do editor. O texto puro
  // da mesma descrição fica em "description". Vazio = descrição só em texto.
  description_html?: string | null;
  // Quem foi mencionado (@nome) na descrição (migration 0076).
  description_mentions?: string[];
  // Texto da aba "Copywrite" (migration 0061): a copy da peça.
  copy_text?: string | null;
  // A copy formatada (migration 0087): HTML limpo do editor. O texto puro da
  // mesma copy fica em "copy_text". Vazio = copy só em texto.
  copy_html?: string | null;
  // Subtarefa (migration 0067): id da tarefa principal. Uma subtarefa é uma
  // tarefa completa; só existe um nível.
  parent_id?: string | null;
  status: TaskStatus;
  position: number;
  // Período (migration 0040): início → entrega. Tarefas antigas podem não
  // ter início.
  start_date?: string | null;
  due_date: string | null;
  due_time: string | null;
  // Hora em que a tarefa começa (migration 0078); "due_time" é a hora em que termina.
  start_time?: string | null;
  repeat_rule: RepeatRule;
  color: string | null;
  page_id: string | null;
  project_id: string | null;
  // Tipo (migration 0085): na "postagem", a copy e o post do cliente aparecem
  // em Detalhes. Ausente = "geral".
  tipo?: "geral" | "postagem";
  // Redes da postagem (migration 0127): os checks ao lado do Tipo. O quadro
  // mostra os ícones delas; o post da tarefa nasce com elas e, quando as redes
  // do post mudam, a tarefa acompanha.
  redes?: RedeDaTarefa[];
  // Status da postagem (migration 0086): etiqueta de andamento da peça; a cor
  // dela é a cor do post no Calendário de postagem.
  post_status_id?: string | null;
  // Projeto do cliente em que a tarefa está (migration 0083), ou nenhum.
  subproject_id?: string | null;
  // Lista de ids de quem é responsável — pode ter mais de uma pessoa, ou
  // nenhuma (array vazio).
  assigned_to: string[];
  created_by: string | null;
  created_by_label: string | null;
  created_at: string;
  // Quando foi concluída (migration 0033: o banco preenche ao ir pra "Concluído").
  completed_at?: string | null;
}

export interface ChecklistItem {
  id: string;
  task_id: string;
  title: string;
  done: boolean;
  position: number;
  created_at: string;
}

export interface TaskComment {
  id: string;
  task_id: string;
  content: string;
  created_by_label: string | null;
  created_at: string;
  // Migration 0039: autor e data da última edição.
  created_by?: string | null;
  edited_at?: string | null;
  // Migration 0064: pessoas mencionadas com "@" no comentário.
  mentions?: string[];
  // Migration 0112: o comentário a que este responde (nulo se não é resposta
  // ou se o original foi excluído).
  reply_to?: string | null;
}

// Aviso do sininho da equipe (migration 0064).
export interface UserNotification {
  id: string;
  profile_id: string;
  type: "mention" | "subtask" | "assigned" | "pedido" | "estrategia" | "reply" | "solicitacao" | "ressarcimento" | "wiki" | "comment";
  title: string;
  body: string;
  // Caminho dentro do d.hub pra onde o clique leva.
  url: string;
  actor_id: string | null;
  task_id: string | null;
  comment_id: string | null;
  read_at: string | null;
  created_at: string;
}

export interface TaskAttachment {
  id: string;
  task_id: string;
  file_name: string;
  file_path: string;
  uploaded_by_label: string | null;
  created_at: string;
  // Pasta do anexo na tarefa (migration 0140).
  pasta?: PastaDoAnexo;
}

export type PastaDoAnexo = "referencia" | "entrega";

export interface TaskHourEntry {
  id: string;
  task_id: string;
  hours: number;
  note: string | null;
  created_by_label: string | null;
  created_at: string;
}

export interface Page {
  id: string;
  title: string;
  // Conteúdo em formato de blocos do BlockNote (array de objetos JSON).
  content: unknown;
  project_id: string | null;
  created_by: string | null;
  created_by_label: string | null;
  created_at: string;
  updated_at: string;
  // Paleta da página (migrations 0125/0126, códigos em lib/wiki-paletas.ts);
  // null = o padrão.
  cor_fundo?: string | null;
}

// Etapa do projeto (portal do cliente) — controla o "stepper" e o rótulo
// do card "Seu projeto". "Projeto iniciado" não é um valor aqui: é sempre
// considerado concluído (a partir da data de criação do projeto).
export type ProjectStatus = "planejamento" | "execucao" | "revisao" | "concluido";

export interface Project {
  id: string;
  name: string;
  // Código do link público de progresso ("/progresso/<share_token>") que dá
  // pra mandar pro cliente — sem precisar de login pra ver.
  share_token: string;
  // Projeto público: todo mundo vê, mesmo quem não é dono e não tem
  // tarefa nele (usado pros projetos que são clientes da empresa).
  // Nasce sempre falso — só vira público quem marcar manualmente.
  is_public: boolean;
  // Portal do cliente (Visão geral) — preenchidos pela equipe em
  // /projetos/[id]. Nascem com status "planejamento" e o resto vazio.
  status: ProjectStatus;
  responsible_id: string | null;
  responsible_label: string | null;
  // As pessoas da equipe que cuidam do cliente (migration 0055) — aparecem
  // no cartão dele na lista de clientes. Ausente = migration não rodada.
  responsible_ids?: string[] | null;
  // Cliente arquivado (migration 0139): sai do menu e da lista principal.
  arquivado_em?: string | null;
  arquivado_por?: string | null;
  // Cor do cliente (migration 0073): vale no cartão das tarefas. Vazio = cor
  // automática (ver corDoCliente em lib/task-colors.ts).
  color?: string | null;
  // Instagram do cliente (migration 0079), pra publicar os posts direto.
  instagram_account_id?: string | null;
  instagram_username?: string | null;
  // Nome do pacote do cliente neste mês (Start, Pro, Elite). Não é coluna da
  // tabela: o servidor preenche (lib/pacotes.ts) pras telas que mostram o
  // tipo de serviço ao lado do nome do cliente.
  pacote_nome?: string | null;
  start_date: string | null;
  target_end_date: string | null;
  // Item manual do checklist ("Responder informações iniciais") — a
  // equipe marca depois de alinhar com o cliente por fora do sistema.
  initial_info_confirmed: boolean;
  created_by: string | null;
  created_by_label: string | null;
  created_at: string;
}

// Item do checklist de onboarding mostrado na "Visão geral" do portal do
// cliente — sempre calculado (get_project_overview), nunca marcado pelo
// cliente: o portal é só leitura (decisão do Erick).
export interface ProjectChecklistItem {
  key: string;
  title: string;
  description: string;
  done: boolean;
}

// Resposta da função get_project_overview(token) — o que a aba "Visão
// geral" do portal do cliente precisa.
export interface ProjectOverview {
  project_name: string;
  status: ProjectStatus;
  responsible_label: string | null;
  start_date: string | null;
  target_end_date: string | null;
  created_at: string;
  checklist: ProjectChecklistItem[];
}

// Resposta da função get_project_team(token) — responsável do projeto +
// quem tem tarefa atribuída nele (não existe um cadastro de "time do
// projeto" à parte).
export interface ProjectTeamMember {
  id: string;
  name: string;
  avatar_url: string | null;
  is_responsible: boolean;
}

export type ProjectNotificationType =
  | "document"
  | "invoice"
  | "task"
  | "task_done"
  | "message"
  | "status"
  | "post"
  | "analysis";

// Linha de project_notifications — alimentada só por gatilhos (nunca por
// texto solto da equipe). Serve tanto pro sino de notificações quanto
// pro "Histórico de atividades" no portal do cliente.
export interface ProjectNotification {
  id: string;
  type: ProjectNotificationType;
  title: string;
  body: string;
  created_at: string;
}

export type MessageSenderType = "team" | "client";

// Linha de project_messages, do lado da equipe (aba "Mensagens" em
// /projetos/[id]) — inclui project_id porque vem direto da tabela.
export interface ProjectMessage {
  id: string;
  project_id: string;
  sender_type: MessageSenderType;
  sender_label: string;
  content: string;
  created_at: string;
}

// Resposta de get_project_messages(token)/send_project_message — o que o
// portal do cliente usa (sem project_id, que não faz sentido expor).
export interface PublicProjectMessage {
  id: string;
  sender_type: MessageSenderType;
  sender_label: string;
  content: string;
  created_at: string;
}

// Resposta da função get_project_progress(token) — o resumo público que a
// página /progresso/<token> mostra pro cliente, sem informações internas.
export interface ProjectProgress {
  project_name: string;
  total: number;
  concluidas: number;
  andamento: number;
  abertas: number;
  canceladas: number;
  tasks: {
    id: string;
    title: string;
    status: TaskStatus;
    due_date: string | null;
  }[];
}

// Versões enxutas de DriveFolder/DriveFile devolvidas pela função
// get_project_documents(token) — só os campos que fazem sentido mostrar
// pro cliente (sem owner_id, project_id etc). "publicUrl" é calculada no
// servidor (app/progresso/[token]/page.tsx) antes de chegar no componente.
export interface PublicDriveFolder {
  id: string;
  name: string;
}

export interface PublicDriveFile {
  id: string;
  folder_id: string | null;
  file_name: string;
  file_path: string;
  file_size: number | null;
  created_at: string;
}

// Resposta da função get_project_documents(token) — os documentos
// compartilhados (não-privados) do projeto, mostrados na página pública
// /progresso/<token>.
export interface ProjectDocuments {
  folders: PublicDriveFolder[];
  files: PublicDriveFile[];
}

// "cancelled" existe só pra fatura emitida por engano — o "vencida" que
// aparece pro cliente é calculado (pending + due_date passado), não é um
// status gravado (ver lib/invoices.ts).
export type InvoiceStatus = "pending" | "paid" | "cancelled";

// Um serviço dentro de uma fatura que veio do Relatório mensal (coluna
// invoices.items, migration 0045) — o detalhe que o cliente vê.
export interface InvoiceItem {
  // Parte do desconto da fatura que é deste item (só pra mostrar na linha).
  discount?: number;
  name: string;
  detail: string | null;
  quantity: number;
  unit_price: number;
  total: number;
  recurring: boolean;
  // true = serviço incluído no pacote do cliente: aparece na fatura sem
  // valor próprio (o valor está na linha do pacote).
  included?: boolean;
}

export interface Invoice {
  id: string;
  project_id: string;
  description: string;
  amount: number;
  due_date: string;
  status: InvoiceStatus;
  paid_at: string | null;
  file_path: string | null;
  created_by_label: string | null;
  created_at: string;
}

// Resposta da função get_project_invoices(token) — só o essencial, pra
// mostrar na página pública /progresso/<token>.
export interface PublicInvoice {
  id: string;
  description: string;
  amount: number;
  due_date: string;
  status: InvoiceStatus;
  paid_at: string | null;
  file_path: string | null;
  // Só nas faturas enviadas pelo Relatório mensal (migration 0045).
  items?: InvoiceItem[] | null;
  // Nome da empresa quando a fatura é de uma empresa do cliente (migration
  // 0099); vazio nas faturas do próprio cliente.
  company?: string | null;
  // Faturamento avançado (migration 0098): número, desconto, imposto,
  // parcelas e quem emite / quem paga. Só vêm nas faturas "advanced".
  advanced?: boolean;
  number?: string | null;
  discount?: number;
  tax_percent?: number;
  tax_label?: string | null;
  tax_added?: boolean;
  notes?: string | null;
  reference_month?: string | null;
  created_at?: string;
  installments?: PublicInstallment[] | null;
  issuer?: PublicIssuer | null;
  client?: PublicBillingClient | null;
}

export interface PublicInstallment {
  position: number;
  amount: number;
  due_date: string;
  status: "pending" | "paid";
  paid_at: string | null;
}

export interface PublicIssuer {
  legal_name: string | null;
  document: string | null;
  address: string | null;
  email: string | null;
  phone: string | null;
  pix_type: string | null;
  pix_key: string | null;
  bank_info: string | null;
}

export interface PublicBillingClient {
  legal_name: string | null;
  document: string | null;
  address: string | null;
  billing_email: string | null;
  contact_name: string | null;
}

// Linha de optimizations (migration 0043) — otimização diária do tráfego,
// registrada na aba "Otimizações" de /projetos/[id].
export interface Optimization {
  id: string;
  project_id: string;
  opt_date: string;
  place: string;
  action_taken: string;
  justification: string | null;
  created_by: string | null;
  created_by_label: string | null;
  created_at: string;
  edited_at: string | null;
}

// Análise de relatório (migration 0058): a leitura que a liderança e o
// tráfego escrevem sobre os números do Analytics de um cliente. O cliente lê
// no portal dele.
export interface ReportAnalysis {
  id: string;
  project_id: string;
  content: string;
  author_id: string | null;
  author_label: string;
  // O período que estava na tela quando a análise foi escrita.
  period_start: string | null;
  period_end: string | null;
  created_at: string;
  edited_at: string | null;
}

// Preview de posts (migration 0051): o post que o colaborador monta pro
// cliente aprovar. Ver lib/posts.ts pros rótulos de cada valor.
export type PostCategory = "carrossel" | "estatico" | "reel" | "shorts" | "youtube" | "story" | "documento";
export type PostNetwork = "instagram" | "facebook" | "tiktok" | "linkedin" | "youtube";
// Redes da tarefa de postagem (0127/0128): as do post e mais Spotify,
// WhatsApp e InCicle, que só existem na tarefa (o post do cliente tem prévia
// por rede).
export type RedeDaTarefa = PostNetwork | "spotify" | "whatsapp" | "incicle";
export type PostStatus = "rascunho" | "enviado" | "ajuste" | "publicado";

// Um arquivo do post, guardado em posts.media. "path" é o caminho no bucket
// privado "post-media". "pdf" é o carrossel em PDF do LinkedIn (migration 0121).
export interface PostMedia {
  path: string;
  type: "image" | "video" | "pdf";
  name: string;
  size: number;
  // Vídeo do Google Drive (migration 0070): em vez de um arquivo no bucket, o
  // post guarda o código do arquivo no Drive e o preview toca pelo player do
  // Drive. "path" fica só como identificador do item.
  source?: "drive";
  drive_id?: string;
  // Versão leve da imagem (lib/miniatura-de-imagem.ts), na mesma pasta. As telas
  // mostram esta; "Baixar" e o Instagram usam sempre o original ("path").
  thumb?: string;
}

export interface Post {
  id: string;
  project_id: string;
  category: PostCategory;
  caption: string;
  networks: PostNetwork[];
  scheduled_date: string | null;
  media: PostMedia[];
  // Capa (migration 0059): uma imagem, opcional, nos formatos de vídeo único
  // (reel, Shorts e vídeo do YouTube, onde é a miniatura).
  cover: PostMedia | null;
  // De qual tarefa o post saiu (migration 0062), se saiu de uma.
  task_id?: string | null;
  // Publicação no Instagram (migration 0079): só o servidor grava.
  ig_estado?: "preparando" | "publicando" | "publicado" | "erro" | null;
  ig_media_id?: string | null;
  ig_permalink?: string | null;
  ig_publicado_em?: string | null;
  ig_erro?: string | null;
  status: PostStatus;
  sent_count: number;
  sent_at: string | null;
  created_by: string | null;
  created_by_label: string | null;
  created_at: string;
  updated_at: string;
}

export interface PostComment {
  id: string;
  post_id: string;
  sender_type: MessageSenderType;
  sender_label: string;
  sender_id: string | null;
  content: string;
  // true = veio com o botão "Pedir ajuste" do cliente.
  is_adjust: boolean;
  // Quem foi mencionado com "@" na resposta da equipe (migration 0081).
  mentions?: string[];
  created_at: string;
}

// O que o portal do cliente recebe de get_project_posts(token): só posts já
// enviados, com os comentários, e cada arquivo já com o link assinado que o
// servidor gerou ("url"; vazio se o link falhou).
export type PublicPostComment = Omit<PostComment, "post_id" | "sender_id">;

export interface PublicPost {
  id: string;
  category: PostCategory;
  caption: string;
  networks: PostNetwork[];
  scheduled_date: string | null;
  // "url" é o que a tela mostra (a miniatura, se tem); "urlOriginal" é o arquivo
  // de verdade, pro Baixar.
  media: (PostMedia & { url: string; urlOriginal?: string })[];
  cover: (PostMedia & { url: string; urlOriginal?: string }) | null;
  status: Exclude<PostStatus, "rascunho">;
  sent_count: number;
  sent_at: string | null;
  comments: PublicPostComment[];
}

export interface DriveFolder {
  id: string;
  name: string;
  // Cliente e Projeto são a mesma coisa agora: os arquivos de um cliente
  // vivem dentro do projeto dele (aba "Arquivos" de /projetos/[id]). Nulo =
  // Drive "Geral" (Meus arquivos / Compartilhados).
  project_id: string | null;
  parent_folder_id: string | null;
  // Nulo = compartilhado (todo mundo vê). Preenchido = privado, só o dono vê.
  owner_id: string | null;
  created_by_label: string | null;
  created_at: string;
}

export interface DriveFile {
  id: string;
  folder_id: string | null;
  // Cliente e Projeto são a mesma coisa agora: os arquivos de um cliente
  // vivem dentro do projeto dele (aba "Arquivos" de /projetos/[id]). Nulo =
  // Drive "Geral" (Meus arquivos / Compartilhados).
  project_id: string | null;
  // Nulo = compartilhado (todo mundo vê). Preenchido = privado, só o dono vê.
  owner_id: string | null;
  file_name: string;
  file_path: string;
  file_size: number | null;
  uploaded_by_label: string | null;
  created_at: string;
}

export interface Profile {
  id: string;
  // Nem toda consulta busca o e-mail (a maior parte da tela usa username);
  // por isso é opcional em vez de sempre exigido.
  email?: string | null;
  username: string | null;
  name: string | null;
  avatar_url: string | null;
  // Pessoa que saiu da equipe (migration 0084): não entra mais nas listas de
  // escolha (responsável, menção, participantes...), mas o nome continua no
  // histórico. Ausente = ativa.
  ativo?: boolean | null;
}

export interface PersonalApiToken {
  id: string;
  token_prefix: string;
  label: string | null;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

export type TaskRequestStatus = "pending" | "accepted" | "declined";

export interface TaskRequest {
  id: string;
  title: string;
  description: string | null;
  project_id: string | null;
  requested_by: string;
  requested_by_label: string | null;
  requested_to: string;
  status: TaskRequestStatus;
  // Preenchido quando aceita: o id da tarefa criada a partir do pedido.
  task_id: string | null;
  created_at: string;
  resolved_at: string | null;
  // Campos extras do formulário (estilo "Solicitação Marketing"). client_id
  // continua existindo no banco (histórico de antes do Cliente virar
  // Projeto), mas o formulário atual só usa project_id.
  demand_type: string | null;
  phone: string | null;
  context_status: string | null;
  urgency: string | null;
  due_date: string | null;
  drive_url: string | null;
  // Preenchido quando a solicitação veio de um cliente (/cliente, migration 0032).
  client_login_id?: string | null;
}

// Comentário numa solicitação (migration 0115): da equipe ou do cliente (/cliente).
export interface TaskRequestComment {
  id: string;
  request_id: string;
  sender_type: "team" | "client";
  sender_id?: string | null;
  sender_label: string;
  content: string;
  created_at: string;
}

export interface Channel {
  id: string;
  name: string;
  created_at: string;
  // Canal privado: só os membros (channel_members) veem — migration 0035.
  is_private?: boolean;
}

export interface Message {
  id: string;
  sender_id: string;
  recipient_id: string | null;
  channel_id: string | null;
  content: string;
  created_at: string;
  // Anexo (migration 0036) — arquivo no bucket privado "chat-files".
  attachment_path?: string | null;
  attachment_name?: string | null;
  attachment_mime?: string | null;
  attachment_size?: number | null;
  // Quem foi mencionado com "@" (migration 0080).
  mentions?: string[];
}

// Arquivo anexado a uma ata (migration 0141).
export interface ArquivoDaAta {
  id: string;
  ata_id: string;
  file_name: string;
  file_path: string;
  file_size: number | null;
  uploaded_by_label: string | null;
  created_by: string | null;
  created_at: string;
}

// Ata de reunião (migration 0082). project_id null = reunião interna.
// transcricao_* só o servidor grava (lib/actions/atas.ts).
export interface Ata {
  id: string;
  project_id: string | null;
  title: string;
  meeting_date: string;
  start_time: string | null;
  end_time: string | null;
  place: string | null;
  participant_ids: string[];
  external_participants: string | null;
  agenda_html: string;
  decisions_html: string;
  next_steps_html: string;
  audio_path: string | null;
  audio_mime: string | null;
  audio_size: number | null;
  audio_seconds: number | null;
  transcricao_status: "processando" | "pronta" | "erro" | null;
  transcricao_id: string | null;
  transcricao_texto: string | null;
  transcricao_erro: string | null;
  transcricao_em: string | null;
  created_by: string | null;
  created_by_label: string | null;
  created_at: string;
  updated_at: string;
}
