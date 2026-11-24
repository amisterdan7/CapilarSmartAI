/**
 * CAPILAR SMART IA — Suite de Integração: Autenticação Firebase em Rotas de IA,
 * Consentimento LGPD e Limpeza de Sessão Local / Troca de Profissional
 *
 * Execução via Firebase Auth Emulator (Node puro, sem necessidade de Java):
 *   npm run test:ai-auth
 */

import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';

process.env.DISABLE_AUTO_START = 'true';
if (!process.env.FIREBASE_PROJECT_ID) {
  process.env.FIREBASE_PROJECT_ID = 'capilar-smart-ia-test';
}

interface TestResult {
  name: string;
  passed: boolean;
  detail?: string;
}

const results: TestResult[] = [];

async function runTest(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    results.push({ name, passed: true });
    console.log(`✅ [PASS] ${name}`);
  } catch (err: any) {
    results.push({ name, passed: false, detail: err?.message || String(err) });
    console.error(`❌ [FAIL] ${name}: ${err?.message || err}`);
  }
}

class MemoryStorage {
  private store = new Map<string, string>();
  get length() {
    return this.store.size;
  }
  key(index: number): string | null {
    return Array.from(this.store.keys())[index] ?? null;
  }
  getItem(key: string): string | null {
    return this.store.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.store.set(key, String(value));
  }
  removeItem(key: string): void {
    this.store.delete(key);
  }
  clear(): void {
    this.store.clear();
  }
}

async function createEmulatorUserAndGetToken(email: string, password: string): Promise<{ uid: string; idToken: string }> {
  const emulatorHost = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
  const url = `http://${emulatorHost}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email,
      password,
      returnSecureToken: true,
    }),
  });

  if (!res.ok) {
    const bodyText = await res.text();
    throw new Error(`Falha ao criar usuária no Auth Emulator (${res.status}): ${bodyText}`);
  }

  const data: any = await res.json();
  assert.ok(data.idToken, 'idToken deve ser retornado pelo Auth Emulator');
  assert.ok(data.localId, 'localId (uid) deve ser retornado pelo Auth Emulator');
  return { uid: data.localId, idToken: data.idToken };
}

async function main() {
  console.log('\n=====================================================================');
  console.log('CAPILAR SMART IA — TESTES DE AUTH IA, LGPD, LIMPEZA E CALCULADORA');
  console.log('=====================================================================\n');

  const emulatorHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  assert.ok(
    emulatorHost,
    'FIREBASE_AUTH_EMULATOR_HOST não definido. Execute com: npm run test:ai-auth'
  );
  console.log(`Firebase Auth Emulator ativo em: ${emulatorHost}\n`);

  const { app } = await import('../server');
  const {
    clearUserLocalSessionData,
    createTrackedObjectURL,
  } = await import('../src/services/storageService');
  const { calculateCapillaryScores } = await import('../src/utils/calculator');

  // Inicia servidor Express em porta efêmera apenas para os testes HTTP
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  assert.ok(address && typeof address === 'object', 'Servidor HTTP de teste não iniciou corretamente');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    // 1. Health check expõe configuração auth sem vazar segredos
    await runTest('GET /api/health informa status e firebaseAuthConfigured=true sem expor chaves', async () => {
      const res = await fetch(`${baseUrl}/api/health`);
      assert.equal(res.status, 200);
      const data: any = await res.json();
      assert.equal(data.status, 'ok');
      assert.equal(data.firebaseAuthConfigured, true);
      assert.equal(data.GEMINI_API_KEY, undefined);
    });

    // 2. Bloqueio de /api/ai-analysis sem header Authorization
    await runTest('POST /api/ai-analysis sem Bearer token retorna 401 AUTH_REQUIRED', async () => {
      const res = await fetch(`${baseUrl}/api/ai-analysis`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ client: { name: 'Ana Teste' }, lgpdAiConsent: true }),
      });
      assert.equal(res.status, 401);
      const data: any = await res.json();
      assert.equal(data.code, 'AUTH_REQUIRED');
    });

    // 3. Bloqueio de /api/ai-hair-face-analysis sem header Authorization
    await runTest('POST /api/ai-hair-face-analysis sem Bearer token retorna 401 AUTH_REQUIRED', async () => {
      const res = await fetch(`${baseUrl}/api/ai-hair-face-analysis`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64: 'data:image/jpeg;base64,AA==', lgpdAiConsent: true }),
      });
      assert.equal(res.status, 401);
      const data: any = await res.json();
      assert.equal(data.code, 'AUTH_REQUIRED');
    });

    // 4. Rejeição de JWT forjado/inválido em ambas as rotas de IA
    await runTest('Rotas de IA rejeitam token JWT inválido ou forjado com 401 INVALID_TOKEN', async () => {
      const fakeJwt = 'eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1aWQiOiJmYWtlIn0.invalidSig';
      const [res1, res2] = await Promise.all([
        fetch(`${baseUrl}/api/ai-analysis`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${fakeJwt}`,
          },
          body: JSON.stringify({ client: { name: 'Ana Teste' }, lgpdAiConsent: true }),
        }),
        fetch(`${baseUrl}/api/ai-hair-face-analysis`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${fakeJwt}`,
          },
          body: JSON.stringify({ imageBase64: 'data:image/jpeg;base64,AA==', lgpdAiConsent: true }),
        }),
      ]);

      assert.equal(res1.status, 401);
      assert.equal(res2.status, 401);
      const d1: any = await res1.json();
      const d2: any = await res2.json();
      assert.equal(d1.code, 'INVALID_TOKEN');
      assert.equal(d2.code, 'INVALID_TOKEN');
    });

    // Cria usuária real no Firebase Auth Emulator
    const { uid, idToken } = await createEmulatorUserAndGetToken(
      `pro.senac.${Date.now()}@capilarsmart.test`,
      'Senac@2026!'
    );

    // 5. Token Firebase válido SEM consentimento LGPD de IA retorna 403 LGPD_AI_CONSENT_REQUIRED
    await runTest('POST /api/ai-analysis autenticado SEM lgpdAiConsent=true retorna 403 LGPD_AI_CONSENT_REQUIRED', async () => {
      const res = await fetch(`${baseUrl}/api/ai-analysis`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          client: { name: 'Cliente Sem Consentimento IA' },
          lgpdAiConsent: false,
        }),
      });
      assert.equal(res.status, 403);
      const data: any = await res.json();
      assert.equal(data.code, 'LGPD_AI_CONSENT_REQUIRED');
    });

    await runTest('POST /api/ai-hair-face-analysis autenticado SEM lgpdAiConsent=true retorna 403 LGPD_AI_CONSENT_REQUIRED', async () => {
      const res = await fetch(`${baseUrl}/api/ai-hair-face-analysis`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          imageBase64: 'data:image/jpeg;base64,AA==',
        }),
      });
      assert.equal(res.status, 403);
      const data: any = await res.json();
      assert.equal(data.code, 'LGPD_AI_CONSENT_REQUIRED');
    });

    // 6. Token Firebase válido + lgpdAiConsent=true retorna 200 e identifica origem real (Gemini vs Fallback)
    await runTest('POST /api/ai-analysis autenticado COM lgpdAiConsent=true retorna 200 e source explícito', async () => {
      const res = await fetch(`${baseUrl}/api/ai-analysis`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          client: { name: 'Maria Fictícia', hairGoal: 'Hidratação e brilho' },
          visual: { curvature: '2B', porosity: 'ALTA', elasticity: 'MEDIA' },
          scores: { dominantNeed: 'RECONSTRUCAO', topNeed: 'Reconstrução Capilar' },
          lgpdAiConsent: true,
        }),
      });
      assert.equal(res.status, 200);
      const data: any = await res.json();
      assert.ok(['ai', 'ai-raw', 'engine', 'expert-system'].includes(data.source), `Origem inesperada: ${data.source}`);
      assert.ok(typeof data.summary === 'string' && data.summary.length > 10);
      console.log(`   -> Verified UID=${uid}, source=${data.source}`);
    });

    await runTest('POST /api/ai-hair-face-analysis autenticado COM lgpdAiConsent=true retorna 200 e source explícito', async () => {
      const res = await fetch(`${baseUrl}/api/ai-hair-face-analysis`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          imageBase64: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
          clientName: 'Maria Fictícia',
          hairGoal: 'Controle de frizz',
          lgpdAiConsent: true,
        }),
      });
      assert.equal(res.status, 200);
      const data: any = await res.json();
      assert.ok(['ai', 'expert-vision'].includes(data.source), `Origem inesperada: ${data.source}`);
      assert.ok(typeof data.faceShape === 'string' && data.faceShape.length > 0);
      console.log(`   -> Verified Vision UID=${uid}, source=${data.source}`);
    });

    // 7. Limpeza local no logout e preservação estrita de outras profissionais
    await runTest('clearUserLocalSessionData apaga chaves, sessionStorage e blob URLs da profissional A sem afetar B', async () => {
      const uidA = 'prof_A_uid';
      const uidB = 'prof_B_uid';

      const mockLocalStorage = new MemoryStorage();
      const mockSessionStorage = new MemoryStorage();
      const revokedUrls: string[] = [];

      mockLocalStorage.setItem(`capilar_smart_user_${uidA}_clients`, JSON.stringify([{ id: 'c1', name: 'Sigilosa A' }]));
      mockLocalStorage.setItem(`capilar_smart_user_${uidA}_evaluations`, JSON.stringify([{ id: 'e1' }]));
      mockLocalStorage.setItem(`capilar_smart_user_${uidA}_products`, JSON.stringify([]));
      mockLocalStorage.setItem(`capilar_smart_user_${uidA}_settings`, JSON.stringify({}));
      mockLocalStorage.setItem(`capilar_smart_user_${uidA}_consents`, JSON.stringify([{ id: 'lgpd1' }]));
      mockLocalStorage.setItem(`capilar_smart_prompt_dismissed_${uidA}`, 'true');

      mockLocalStorage.setItem(`capilar_smart_user_${uidB}_clients`, JSON.stringify([{ id: 'c2', name: 'Cliente Prof B' }]));
      mockSessionStorage.setItem('temp_session_token', 'abc123');

      const origWindow = (globalThis as any).window;
      const origCreate = URL.createObjectURL;
      const origRevoke = URL.revokeObjectURL;

      (globalThis as any).window = {
        localStorage: mockLocalStorage,
        sessionStorage: mockSessionStorage,
      };
      URL.createObjectURL = () => 'blob:https://localhost:3000/foto-temp-a';
      URL.revokeObjectURL = (url: string) => {
        revokedUrls.push(url);
      };

      try {
        const trackedUrl = createTrackedObjectURL({} as Blob);
        assert.equal(trackedUrl, 'blob:https://localhost:3000/foto-temp-a');

        const report = await clearUserLocalSessionData(uidA);

        assert.equal(mockLocalStorage.getItem(`capilar_smart_user_${uidA}_clients`), null);
        assert.equal(mockLocalStorage.getItem(`capilar_smart_user_${uidA}_evaluations`), null);
        assert.equal(mockLocalStorage.getItem(`capilar_smart_user_${uidA}_products`), null);
        assert.equal(mockLocalStorage.getItem(`capilar_smart_user_${uidA}_settings`), null);
        assert.equal(mockLocalStorage.getItem(`capilar_smart_user_${uidA}_consents`), null);
        assert.equal(mockLocalStorage.getItem(`capilar_smart_prompt_dismissed_${uidA}`), null);

        // Profissional B intacta!
        assert.ok(mockLocalStorage.getItem(`capilar_smart_user_${uidB}_clients`)?.includes('Cliente Prof B'));

        // SessionStorage e blob URLs purgados
        assert.equal(mockSessionStorage.length, 0);
        assert.equal(report.clearedSessionStorage, true);
        assert.ok(report.clearedLocalStorageKeys.length >= 6);
        assert.ok(revokedUrls.includes('blob:https://localhost:3000/foto-temp-a'));
      } finally {
        URL.createObjectURL = origCreate;
        URL.revokeObjectURL = origRevoke;
        if (origWindow === undefined) {
          delete (globalThis as any).window;
        } else {
          (globalThis as any).window = origWindow;
        }
      }
    });

    // 8. Integridade da calculadora original (preservada e determinística)
    await runTest('Calculadora capilar original (src/utils/calculator.ts) preservada e determinística', () => {
      const calcSource = fs.readFileSync('src/utils/calculator.ts', 'utf8');
      assert.ok(calcSource.includes('export function calculateCapillaryScores'));
      assert.ok(calcSource.includes('export function generateSalonProtocol'));
      assert.ok(calcSource.includes('export function generateHomeCareRoutine'));
      assert.ok(calcSource.includes('export function generateTreatmentSchedule'));

      const score1 = calculateCapillaryScores(
        {
          scalpType: 'SECO',
          washFrequency: '2_3_VEZES',
          heatTools: 'FREQUENTE',
          chemicalHistory: ['Descoloração/Mechas'],
          perceivedDamages: ['Quebra mecânica', 'Frizz excessivo'],
          poolSunExposure: false,
          waterIntakeLiters: '1L',
        },
        {
          curvature: '3B',
          thickness: 'FINO',
          density: 'MEDIA',
          elasticity: 'BAIXA_EMBORRACHADO',
          porosity: 'ALTA',
          endsState: 'DUPLAS',
          tensileResistance: 'FRAGIL_QUEBRADICO',
          touchSensation: 'RESSECADO_OPOCO',
          frizzLevel: 'INTENSO',
        }
      );

      const score2 = calculateCapillaryScores(
        {
          scalpType: 'SECO',
          washFrequency: '2_3_VEZES',
          heatTools: 'FREQUENTE',
          chemicalHistory: ['Descoloração/Mechas'],
          perceivedDamages: ['Quebra mecânica', 'Frizz excessivo'],
          poolSunExposure: false,
          waterIntakeLiters: '1L',
        },
        {
          curvature: '3B',
          thickness: 'FINO',
          density: 'MEDIA',
          elasticity: 'BAIXA_EMBORRACHADO',
          porosity: 'ALTA',
          endsState: 'DUPLAS',
          tensileResistance: 'FRAGIL_QUEBRADICO',
          touchSensation: 'RESSECADO_OPOCO',
          frizzLevel: 'INTENSO',
        }
      );

      assert.deepEqual(score1, score2);
      assert.equal(score1.dominantNeed, 'RECONSTRUCAO');
      assert.ok(score1.overallHealth >= 0 && score1.overallHealth <= 100);
    });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  const passedCount = results.filter((r) => r.passed).length;
  console.log('\n---------------------------------------------------------------------');
  console.log(`Resumo: ${passedCount}/${results.length} testes passaram.`);
  console.log('---------------------------------------------------------------------\n');

  if (passedCount !== results.length) {
    process.exit(1);
  }
  process.exit(0);
}

main().catch((err) => {
  console.error('Erro fatal na suíte de testes:', err);
  process.exit(1);
});
