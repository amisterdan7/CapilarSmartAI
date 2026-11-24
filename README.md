# CAPILAR SMART IA — PROJETO INTEGRADOR SENAC

Sistema Especialista e Multimodal em Tricologia Cosmética, Visagismo Facial e Protocolos de Bancada para Cabeleireiros e Terapeutas Capilares.

---

## 1. VISÃO GERAL DO PROJETO

* **Finalidade:** Suporte clínico e estético completo na bancada do salão de beleza e sala de aula do SENAC.
* **Fluxo de Atendimento em 10 Etapas:**
  1. Identificação / Seleção de Cliente
  2. Cadastro / Edição Clínica
  3. Anamnese Especializada (química, rotina, queixas)
  4. Análise Visual e Tátil (9 parâmetros com suporte a valores pendentes)
  5. Cálculo e Pontuação Tricológica (Índice de Saúde 0-100)
  6. Resultado e Diagnóstico Estético
  7. Protocolo Imediato de Salão / Lavatório
  8. Prescrição de Home Care
  9. Cronograma Capilar Personalizado (4 semanas)
  10. Histórico Evolutivo e Comparador Visual com Slider de Microscopia

---

## 2. ARQUITETURA E TECNOLOGIAS

* **Frontend:** React 19, TypeScript, Tailwind CSS, Lucide React, Motion.
* **Backend:** Node.js, Express, Vite middleware mode, `@google/genai` (SDK Oficial Gemini).
* **Armazenamento e Nuvem:** Google Cloud Firestore (banco NoSQL) e Firebase Storage (fotografias tricológicas).
* **Armazenamento Offline (Resiliente):** IndexedDB particionado por profissional (`capilar_smart_storage_{uid}`) e LocalStorage isolado.
* **Segurança e Regras:** `firestore.rules` e `storage.rules` com isolamento multi-tenant por UID e imutabilidade clínica (`resource == null`).

---

## 3. INSTALAÇÃO E EXECUÇÃO LOCAL

### Pré-requisitos:
* Node.js versão 20 ou superior.
* Java Runtime Environment (JRE/JDK 11 ou 21) — *necessário apenas se for executar o Firebase Emulator Suite localmente*.

### Passos para Instalação:

```bash
# 1. Extrair os arquivos e entrar na pasta do projeto:
cd capilar-smart-ia

# 2. Instalar as dependências do projeto:
npm install

# 3. Criar o arquivo de ambiente a partir do modelo:
cp .env.example .env

# 4. Iniciar o servidor de desenvolvimento:
npm run dev
```

O aplicativo estará disponível em: `http://localhost:3000`.

---

## 4. VARIÁVEIS DE AMBIENTE (.env)

O arquivo `.env.example` traz o template limpo sem credenciais secretas:

| Variável | Descrição | Onde Obter |
|---|---|---|
| `GEMINI_API_KEY` | Chave de API do Google Gemini para laudo de IA e visagismo | Google AI Studio (`aistudio.google.com`) |
| `VITE_FIREBASE_API_KEY` | Chave pública da Web App do Firebase | Firebase Console -> Configurações do Projeto |
| `VITE_FIREBASE_AUTH_DOMAIN` | Domínio de autenticação do projeto Firebase | Firebase Console -> Project Settings |
| `VITE_FIREBASE_PROJECT_ID` | Identificador único do projeto Firebase | Firebase Console -> Project Settings |
| `FIREBASE_PROJECT_ID` | Opcional (backend): sobrescreve `VITE_FIREBASE_PROJECT_ID` na verificação JWT do servidor | Firebase Console -> Project Settings |
| `VITE_FIREBASE_STORAGE_BUCKET` | Nome do bucket de fotos do Firebase Storage | Firebase Console -> Storage |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | ID do remetente de mensagens | Firebase Console -> Project Settings |
| `VITE_FIREBASE_APP_ID` | ID do aplicativo Web no Firebase | Firebase Console -> Project Settings |

*Nota:* Se as variáveis do Firebase não forem preenchidas, o aplicativo opera automaticamente no **Modo Local** (IndexedDB / LocalStorage isolado). Para habilitar chamadas externas ao Gemini nas rotas `/api/ai-analysis` e `/api/ai-hair-face-analysis`, é obrigatório configurar `GEMINI_API_KEY`, autenticação Firebase do cliente (`VITE_FIREBASE_*`) e `FIREBASE_PROJECT_ID` (ou `VITE_FIREBASE_PROJECT_ID`) no servidor.

---

## 5. COMANDOS E TESTES AUTOMATIZADOS

O projeto conta com suítes de testes unitários, integração HTTP com Emulador Auth e testes estáticos/dinâmicos de segurança:

```bash
# Validação de Tipagem TypeScript (0 erros):
npm run lint

# Testes de Autenticação e Perfis (51 testes):
npm run test:auth

# Testes de Isolamento Multi-Tenant do Firestore (13 testes):
npm run test:isolation

# Testes de Armazenamento Seguro, Quotas e LGPD (17 testes):
npm run test:storage

# Auditoria Estática de Regras de Segurança (7 invariantes):
npm run test:security:static

# Testes de Rotas de IA (Auth Firebase, JWT, LGPD AI Consent), Limpeza Pós-Logout e Calculadora (10 testes, Emulador Auth em Node):
npm run test:ai-auth

# Execução Dinâmica de Regras Firestore/Storage com Emulador Java (requer Java JRE/JDK 11+):
npm run test:security
```

---

## 6. CONTROLES IMPLEMENTADOS E PENDÊNCIAS PARA DADOS REAIS (LGPD)

### Controles já implementados e testados no código-fonte:
* **Autenticação Firebase nas Rotas de IA (`server.ts`):** `/api/ai-analysis` e `/api/ai-hair-face-analysis` exigem `Authorization: Bearer <Firebase ID Token>` validado via `firebase-admin/auth`, retornando `401` sem token/token inválido.
* **Consentimentos LGPD Granulares:**
  * Cadastro de cliente exige aceite explícito (`lgpdConsentGranted`) e separa autorização autônoma para IA (`lgpdAiConsent`, desmarcada por padrão).
  * Galeria de fotografias (`PhotoGalleryManager`) bloqueia envio sem consentimento de prontuário ativo.
  * Rotas de IA verificam `lgpdAiConsent === true` no frontend e no backend (`403 LGPD_AI_CONSENT_REQUIRED`).
* **Limpeza no Logout e Troca de Profissional (`App.tsx`, `storageService.ts`):** Purga de estado em memória, cancelamento de uploads, remoção das chaves `capilar_smart_user_${uid}_*` e `sessionStorage`, limpeza do cache de fotos no IndexedDB (`cached_photos`) e revogação de URLs `blob:` temporárias.
* **Transparência Gemini vs Fallback:** Badges e notificações explícitas diferenciam respostas reais do Gemini (`Gemini IA (Nuvem)` / `Gemini Vision IA (Nuvem)`) dos motores determinísticos locais (`Motor Local (Fallback)` / `Visagismo Local (Fallback)`).

### Pendências de infraestrutura e evolução para clientes reais em produção:
1. **Variáveis de Produção (.env / Secret Manager):** Preencher `VITE_FIREBASE_*`, `FIREBASE_PROJECT_ID` e `GEMINI_API_KEY` no ambiente de destino e confirmar `firebaseAuthConfigured: true` em `/api/health`.
2. **Validação Dinâmica das Regras Firestore/Storage com Java:** Executar `npm run test:security` em máquina com Java JRE/JDK antes do deploy de `firestore.rules` e `storage.rules` em produção (`firebase deploy --only firestore:rules,storage`).
3. **Revogação de Tokens de Download URLs do Storage e Criptografia Offline:** Avaliar assinatura de URLs temporárias / revogação via `firebase-admin` e criptografia AES adicional para fila offline `pending_uploads` em tablets públicos compartilhados.

---

## 7. INSTRUÇÕES PARA SINCRONIZAR COM O GITHUB SEM PERDER O HISTÓRICO

Para enviar este código atualizado ao repositório `https://github.com/ednaascunha-pixel/CapilarSmartAI` preservando os commits anteriores (SEM usar `--force`):

```bash
# 1. No terminal da pasta do projeto:
git init
git remote add origin https://github.com/ednaascunha-pixel/CapilarSmartAI.git

# 2. Buscar o histórico remoto:
git fetch origin

# 3. Criar uma nova branch com a versão estável homologada:
git checkout -b release-v1-homologada

# 4. Adicionar os arquivos atualizados:
git add .
git commit -m "feat(release): Versão estável e homologada com regras de segurança, isolamento e imutabilidade"

# 5. Enviar a branch para o GitHub com segurança:
git push origin release-v1-homologada
```
*No GitHub, basta abrir um Pull Request da branch `release-v1-homologada` para a `main`, preservando 100% do histórico original de commits da cliente.*

---

## 8. PROCEDIMENTOS PARA INSTALAÇÃO EM ANDROID E IPHONE

Para empacotar o projeto como aplicativo instalável:

### Opção A: PWA (Progressive Web App — Sem custo de lojas)
1. Adicionar `public/manifest.json` com nome, cores de tema (`#060913`, `#f72585`) e ícones 192x192 e 512x512.
2. No Android (Chrome), a profissional toca no menu e seleciona *"Adicionar à tela inicial"*.
3. No iPhone (Safari), a profissional toca em Compartilhar e escolhe *"Adicionar à Tela de Início"*.

### Opção B: Aplicativo Nativo via Capacitor (Para Google Play / Apple App Store)
```bash
npm install @capacitor/core @capacitor/cli @capacitor/android @capacitor/ios
npx cap init "Capilar Smart IA" "com.capilarsmart.ia" --web-dir dist
npm run build
npx cap add android
npx cap add ios
npx cap open android   # Abre no Android Studio para gerar APK
npx cap open ios       # Abre no Xcode para compilar para iPhone
```
