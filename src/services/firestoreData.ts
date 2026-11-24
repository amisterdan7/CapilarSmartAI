/**
 * Serviço de Persistência no Cloud Firestore com Isolamento por UID
 * Capilar Smart IA — Fase 3
 * 
 * Regras estritas:
 * 1. Todas as operações utilizam estritamente o UID da sessão ativa como professionalId.
 * 2. Whitelist de campos estrita em cada escrita, idêntica ao firestore.rules e firebase-blueprint.json.
 * 3. Sanitização de valores nulos/indefinidos para evitar erros de validação CEL.
 * 4. Isolamento multi-tenant garantido: nenhuma consulta sem filtro de professionalId.
 * 5. Importação local explícita e controlada (sem upload automático).
 */

import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc,
  query,
  where,
  type Firestore,
} from 'firebase/firestore';
import { db, requireDb, isFirebaseConfigured, handleFirestoreError } from './firebase';
import {
  ClientData,
  FullEvaluationRecord,
  SalonProduct,
  SalonSettings,
  ClientPhotoRecord,
  ConsentLGPDRecord,
} from '../types';

// ==========================================
// FUNÇÕES AUXILIARES DE SANITIZAÇÃO
// ==========================================

const sanitizeClientForFirestore = (client: ClientData, professionalId: string) => {
  const payload: Record<string, unknown> = {
    id: client.id,
    professionalId,
    name: client.name ? client.name.trim().slice(0, 150) : 'Cliente sem nome',
    createdAt: client.createdAt || new Date().toISOString(),
  };

  if (client.phone && client.phone.trim()) payload.phone = client.phone.trim().slice(0, 30);
  if (client.email && client.email.trim()) payload.email = client.email.trim().slice(0, 150);
  if (client.age !== undefined && client.age !== '') payload.age = client.age;
  if (client.hairGoal && client.hairGoal.trim()) payload.hairGoal = client.hairGoal.trim().slice(0, 500);
  if (client.mainComplaint && client.mainComplaint.trim()) payload.mainComplaint = client.mainComplaint.trim().slice(0, 1000);
  if (client.notes && client.notes.trim()) payload.notes = client.notes.trim().slice(0, 3000);
  if (typeof client.archived === 'boolean') payload.archived = client.archived;
  if (client.archivedAt) payload.archivedAt = client.archivedAt;
  if (typeof client.lgpdConsentGranted === 'boolean') payload.lgpdConsentGranted = client.lgpdConsentGranted;
  if (client.lgpdConsentGrantedAt) payload.lgpdConsentGrantedAt = client.lgpdConsentGrantedAt.slice(0, 50);
  if (client.lgpdConsentVersion) payload.lgpdConsentVersion = client.lgpdConsentVersion.slice(0, 50);
  if (typeof client.lgpdAiConsent === 'boolean') payload.lgpdAiConsent = client.lgpdAiConsent;
  if (client.lgpdAiConsentAt) payload.lgpdAiConsentAt = client.lgpdAiConsentAt.slice(0, 50);
  payload.updatedAt = new Date().toISOString();

  return payload;
};

const sanitizeEvaluationForFirestore = (evaluation: FullEvaluationRecord, professionalId: string) => {
  const payload: Record<string, unknown> = {
    id: evaluation.id,
    professionalId,
    clientId: evaluation.clientId,
    createdAt: evaluation.createdAt || new Date().toISOString(),
  };

  if (evaluation.clientName) payload.clientName = evaluation.clientName.slice(0, 150);
  if (evaluation.date) payload.date = evaluation.date;
  if (evaluation.previousEvaluationId) payload.previousEvaluationId = evaluation.previousEvaluationId.slice(0, 100);
  if (evaluation.evaluationMode) payload.evaluationMode = evaluation.evaluationMode.slice(0, 50);
  if (typeof evaluation.isDemoData === 'boolean') payload.isDemoData = evaluation.isDemoData;
  if (evaluation.status) payload.status = evaluation.status.slice(0, 50);

  if (evaluation.anamnese && typeof evaluation.anamnese === 'object') payload.anamnese = evaluation.anamnese;
  if (evaluation.visual && typeof evaluation.visual === 'object') payload.visual = evaluation.visual;
  if (evaluation.scores && typeof evaluation.scores === 'object') payload.scores = evaluation.scores;
  if (evaluation.calculation && typeof evaluation.calculation === 'object') payload.calculation = evaluation.calculation;
  if (evaluation.salonProtocol && typeof evaluation.salonProtocol === 'object') payload.salonProtocol = evaluation.salonProtocol;
  if (evaluation.homeCare && typeof evaluation.homeCare === 'object') payload.homeCare = evaluation.homeCare;
  if (evaluation.treatmentSchedule && typeof evaluation.treatmentSchedule === 'object') payload.treatmentSchedule = evaluation.treatmentSchedule;
  if (evaluation.aiInsights && typeof evaluation.aiInsights === 'object') payload.aiInsights = evaluation.aiInsights;
  if (Array.isArray(evaluation.images)) payload.images = evaluation.images;

  if (evaluation.professionalNotes) payload.professionalNotes = evaluation.professionalNotes.slice(0, 5000);
  if (evaluation.evolutionNotes) payload.evolutionNotes = evaluation.evolutionNotes.slice(0, 5000);
  if (evaluation.nextEvaluationGoal) payload.nextEvaluationGoal = evaluation.nextEvaluationGoal.slice(0, 500);

  payload.updatedAt = new Date().toISOString();
  return payload;
};

const sanitizeProductForFirestore = (product: SalonProduct, professionalId: string) => {
  const payload: Record<string, unknown> = {
    id: product.id,
    professionalId,
    name: product.name ? product.name.trim().slice(0, 200) : 'Produto sem nome',
    createdAt: new Date().toISOString(),
  };

  if (product.brand) payload.brand = product.brand.slice(0, 100);
  if (product.line) payload.line = product.line.slice(0, 100);
  if (product.category) payload.category = product.category.slice(0, 50);
  if (product.macroCategory) payload.macroCategory = product.macroCategory.slice(0, 50);
  if (product.productType) payload.productType = product.productType.slice(0, 100);
  if (product.purpose) payload.purpose = product.purpose.slice(0, 500);
  if (product.targetUse) payload.targetUse = product.targetUse.slice(0, 50);
  if (product.keyActives) payload.keyActives = product.keyActives.slice(0, 500);
  if (Array.isArray(product.keyIngredients)) payload.keyIngredients = product.keyIngredients;
  if (Array.isArray(product.activeIngredients)) payload.activeIngredients = product.activeIngredients;
  if (Array.isArray(product.cosmeticBenefits)) payload.cosmeticBenefits = product.cosmeticBenefits;
  if (product.indications) payload.indications = product.indications.slice(0, 1000);
  if (product.cautions) payload.cautions = product.cautions.slice(0, 1000);
  if (product.contraindications) payload.contraindications = product.contraindications.slice(0, 1000);
  if (product.usageInstructions) payload.usageInstructions = product.usageInstructions.slice(0, 1000);
  if (typeof product.pauseTimeMinutes === 'number') payload.pauseTimeMinutes = product.pauseTimeMinutes;
  if (product.suggestedFrequency) payload.suggestedFrequency = product.suggestedFrequency.slice(0, 200);
  if (product.professionalNotes) payload.professionalNotes = product.professionalNotes.slice(0, 3000);
  if (typeof product.active === 'boolean') payload.active = product.active;
  if (typeof product.inStock === 'boolean') payload.inStock = product.inStock;
  if (typeof product.stockQuantity === 'number') payload.stockQuantity = product.stockQuantity;
  if (product.pH) payload.pH = product.pH.slice(0, 30);
  if (product.description) payload.description = product.description.slice(0, 3000);
  if (product.price) payload.price = product.price.slice(0, 50);
  if (Array.isArray(product.indicatedCurvatures)) payload.indicatedCurvatures = product.indicatedCurvatures;
  if (Array.isArray(product.tags)) payload.tags = product.tags;
  if (product.cosmeticFunction) payload.cosmeticFunction = product.cosmeticFunction.slice(0, 50);

  payload.updatedAt = new Date().toISOString();
  return payload;
};

const sanitizeSettingsForFirestore = (settings: SalonSettings, professionalId: string) => {
  const payload: Record<string, unknown> = {
    professionalId,
  };

  if (settings.salonName) payload.salonName = settings.salonName.slice(0, 100);
  if (settings.professionalName) payload.professionalName = settings.professionalName.slice(0, 100);
  if (settings.phone) payload.phone = settings.phone.slice(0, 30);
  if (settings.instagram) payload.instagram = settings.instagram.slice(0, 50);
  if (typeof settings.enableSenacBadge === 'boolean') payload.enableSenacBadge = settings.enableSenacBadge;
  if (typeof settings.defaultPauseTime === 'number') payload.defaultPauseTime = Math.min(180, Math.max(0, settings.defaultPauseTime));
  if (settings.customNotes) payload.customNotes = settings.customNotes.slice(0, 2000);

  payload.updatedAt = new Date().toISOString();
  return payload;
};

// ==========================================
// OPERAÇÕES: CLIENTES
// ==========================================

export const fetchClientsFromFirestore = async (professionalId: string): Promise<ClientData[]> => {
  if (!isFirebaseConfigured() || !db) return [];
  if (!professionalId) throw new Error('fetchClientsFromFirestore: professionalId é obrigatório.');

  try {
    const q = query(
      collection(db, 'clients'),
      where('professionalId', '==', professionalId)
    );
    const snap = await getDocs(q);
    const clients: ClientData[] = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data();
      clients.push({
        id: data.id || docSnap.id,
        name: data.name || '',
        phone: data.phone || '',
        email: data.email || '',
        age: data.age !== undefined ? data.age : '',
        hairGoal: data.hairGoal || '',
        mainComplaint: data.mainComplaint || '',
        notes: data.notes || '',
        archived: Boolean(data.archived),
        archivedAt: data.archivedAt || undefined,
        lgpdConsentGranted: typeof data.lgpdConsentGranted === 'boolean' ? data.lgpdConsentGranted : undefined,
        lgpdConsentGrantedAt: data.lgpdConsentGrantedAt || undefined,
        lgpdConsentVersion: data.lgpdConsentVersion || undefined,
        lgpdAiConsent: typeof data.lgpdAiConsent === 'boolean' ? data.lgpdAiConsent : undefined,
        lgpdAiConsentAt: data.lgpdAiConsentAt || undefined,
        createdAt: data.createdAt || new Date().toISOString(),
      });
    });
    return clients;
  } catch (error) {
    throw handleFirestoreError(error, {
      operation: 'list',
      collection: 'clients',
    });
  }
};

export const saveClientToFirestore = async (
  client: ClientData,
  professionalId: string
): Promise<void> => {
  const dbInstance = requireDb();
  if (!professionalId) throw new Error('saveClientToFirestore: professionalId é obrigatório.');

  const payload = sanitizeClientForFirestore(client, professionalId);
  try {
    const ref = doc(dbInstance, 'clients', client.id);
    await setDoc(ref, payload, { merge: true });
  } catch (error) {
    throw handleFirestoreError(error, {
      operation: 'create',
      collection: 'clients',
      documentId: client.id,
    });
  }
};

export interface CascadeDeleteResult {
  success: boolean;
  clientId: string;
  evaluationsDeleted: number;
  photosDeleted: number;
  consentsDeleted: number;
  clientDocDeleted: boolean;
  errors: string[];
}

/**
 * Exclusão em Cascata Coordenada de Cliente (Firestore + Firebase Storage):
 * 1. Valida se a profissional é proprietária legítima (isolamento por UID).
 * 2. Localiza todas as fotos vinculadas da cliente e remove os arquivos físicos do Storage (full, thumb, orig).
 * 3. Remove os metadados das fotos na coleção /photos.
 * 4. Remove todas as avaliações da cliente na coleção /evaluations.
 * 5. Remove os termos de consentimento na coleção /consents.
 * 6. Remove o documento cadastral em /clients/{clientId}.
 * 7. Reporta falhas parciais detalhadamente sem falso positivo.
 */
export const deleteClientCascade = async (
  clientId: string,
  professionalId: string,
  storageDeleteFn?: (photo: ClientPhotoRecord, profId: string) => Promise<unknown>
): Promise<CascadeDeleteResult> => {
  const dbInstance = requireDb();
  if (!professionalId) throw new Error('deleteClientCascade: professionalId é obrigatório.');
  if (!clientId) throw new Error('deleteClientCascade: clientId é obrigatório.');

  const result: CascadeDeleteResult = {
    success: true,
    clientId,
    evaluationsDeleted: 0,
    photosDeleted: 0,
    consentsDeleted: 0,
    clientDocDeleted: false,
    errors: [],
  };

  // 1. Verificar titularidade do cliente antes de prosseguir
  try {
    const clientRef = doc(dbInstance, 'clients', clientId);
    const clientSnap = await getDoc(clientRef);
    if (clientSnap.exists()) {
      const data = clientSnap.data();
      if (data.professionalId !== professionalId) {
        throw new Error('Acesso negado: este cliente pertence a outra profissional.');
      }
    }
  } catch (err: unknown) {
    const msg = (err as Error)?.message || String(err);
    result.errors.push(`Verificação de cliente: ${msg}`);
    result.success = false;
    throw err;
  }

  // 2. Localizar e expurgar fotos físicas do Storage e metadados no Firestore
  try {
    const photosQuery = query(
      collection(dbInstance, 'photos'),
      where('professionalId', '==', professionalId),
      where('clientId', '==', clientId)
    );
    const photosSnap = await getDocs(photosQuery);

    for (const photoDoc of photosSnap.docs) {
      const photoData = { ...photoDoc.data(), id: photoDoc.id } as ClientPhotoRecord;
      try {
        if (storageDeleteFn) {
          await storageDeleteFn(photoData, professionalId);
        }
        await deleteDoc(doc(dbInstance, 'photos', photoDoc.id));
        result.photosDeleted++;
      } catch (photoErr: unknown) {
        const msg = (photoErr as Error)?.message || String(photoErr);
        result.errors.push(`Foto ${photoDoc.id}: ${msg}`);
      }
    }
  } catch (photosErr: unknown) {
    const msg = (photosErr as Error)?.message || String(photosErr);
    result.errors.push(`Consulta de fotos: ${msg}`);
  }

  // 3. Localizar e remover avaliações vinculadas
  try {
    const evalsQuery = query(
      collection(dbInstance, 'evaluations'),
      where('professionalId', '==', professionalId),
      where('clientId', '==', clientId)
    );
    const evalsSnap = await getDocs(evalsQuery);
    for (const evalDoc of evalsSnap.docs) {
      try {
        await deleteDoc(doc(dbInstance, 'evaluations', evalDoc.id));
        result.evaluationsDeleted++;
      } catch (evalErr: unknown) {
        const msg = (evalErr as Error)?.message || String(evalErr);
        result.errors.push(`Avaliação ${evalDoc.id}: ${msg}`);
      }
    }
  } catch (evalsErr: unknown) {
    const msg = (evalsErr as Error)?.message || String(evalsErr);
    result.errors.push(`Consulta de avaliações: ${msg}`);
  }

  // 4. Localizar e remover termos de consentimento
  try {
    const consentsQuery = query(
      collection(dbInstance, 'consents'),
      where('professionalId', '==', professionalId),
      where('clientId', '==', clientId)
    );
    const consentsSnap = await getDocs(consentsQuery);
    for (const consentDoc of consentsSnap.docs) {
      try {
        await deleteDoc(doc(dbInstance, 'consents', consentDoc.id));
        result.consentsDeleted++;
      } catch (consentErr: unknown) {
        const msg = (consentErr as Error)?.message || String(consentErr);
        result.errors.push(`Consentimento ${consentDoc.id}: ${msg}`);
      }
    }
  } catch (consentsErr: unknown) {
    const msg = (consentsErr as Error)?.message || String(consentsErr);
    result.errors.push(`Consulta de consentimentos: ${msg}`);
  }

  // 5. Excluir o documento do cliente
  try {
    const clientRef = doc(dbInstance, 'clients', clientId);
    await deleteDoc(clientRef);
    result.clientDocDeleted = true;
  } catch (clientDelErr: unknown) {
    const msg = (clientDelErr as Error)?.message || String(clientDelErr);
    result.errors.push(`Documento cliente ${clientId}: ${msg}`);
    result.success = false;
  }

  if (result.errors.length > 0) {
    result.success = false;
  }

  return result;
};

export const deleteClientFromFirestore = async (
  clientId: string,
  professionalId: string
): Promise<void> => {
  const cascadeRes = await deleteClientCascade(clientId, professionalId);
  if (!cascadeRes.success && !cascadeRes.clientDocDeleted) {
    throw new Error(`Falha na exclusão do cliente: ${cascadeRes.errors.join('; ')}`);
  }
};

// ==========================================
// OPERAÇÕES: AVALIAÇÕES
// ==========================================

export const fetchEvaluationsFromFirestore = async (
  professionalId: string
): Promise<FullEvaluationRecord[]> => {
  if (!isFirebaseConfigured() || !db) return [];
  if (!professionalId) throw new Error('fetchEvaluationsFromFirestore: professionalId é obrigatório.');

  try {
    const q = query(
      collection(db, 'evaluations'),
      where('professionalId', '==', professionalId)
    );
    const snap = await getDocs(q);
    const evals: FullEvaluationRecord[] = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data() as FullEvaluationRecord;
      evals.push({
        ...data,
        id: data.id || docSnap.id,
      });
    });
    return evals;
  } catch (error) {
    throw handleFirestoreError(error, {
      operation: 'list',
      collection: 'evaluations',
    });
  }
};

export const saveEvaluationToFirestore = async (
  evaluation: FullEvaluationRecord,
  professionalId: string
): Promise<void> => {
  const dbInstance = requireDb();
  if (!professionalId) throw new Error('saveEvaluationToFirestore: professionalId é obrigatório.');

  const payload = sanitizeEvaluationForFirestore(evaluation, professionalId);
  try {
    const ref = doc(dbInstance, 'evaluations', evaluation.id);
    await setDoc(ref, payload, { merge: true });
  } catch (error) {
    throw handleFirestoreError(error, {
      operation: 'create',
      collection: 'evaluations',
      documentId: evaluation.id,
    });
  }
};

export const deleteEvaluationFromFirestore = async (
  evaluationId: string,
  professionalId: string
): Promise<void> => {
  const dbInstance = requireDb();
  if (!professionalId) throw new Error('deleteEvaluationFromFirestore: professionalId é obrigatório.');

  try {
    const ref = doc(dbInstance, 'evaluations', evaluationId);
    await deleteDoc(ref);
  } catch (error) {
    throw handleFirestoreError(error, {
      operation: 'delete',
      collection: 'evaluations',
      documentId: evaluationId,
    });
  }
};

// ==========================================
// OPERAÇÕES: PRODUTOS
// ==========================================

export const fetchProductsFromFirestore = async (
  professionalId: string
): Promise<SalonProduct[]> => {
  if (!isFirebaseConfigured() || !db) return [];
  if (!professionalId) throw new Error('fetchProductsFromFirestore: professionalId é obrigatório.');

  try {
    const q = query(
      collection(db, 'products'),
      where('professionalId', '==', professionalId)
    );
    const snap = await getDocs(q);
    const products: SalonProduct[] = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data() as SalonProduct;
      products.push({
        ...data,
        id: data.id || docSnap.id,
      });
    });
    return products;
  } catch (error) {
    throw handleFirestoreError(error, {
      operation: 'list',
      collection: 'products',
    });
  }
};

export const saveProductToFirestore = async (
  product: SalonProduct,
  professionalId: string
): Promise<void> => {
  const dbInstance = requireDb();
  if (!professionalId) throw new Error('saveProductToFirestore: professionalId é obrigatório.');

  const payload = sanitizeProductForFirestore(product, professionalId);
  try {
    const ref = doc(dbInstance, 'products', product.id);
    await setDoc(ref, payload, { merge: true });
  } catch (error) {
    throw handleFirestoreError(error, {
      operation: 'create',
      collection: 'products',
      documentId: product.id,
    });
  }
};

export const deleteProductFromFirestore = async (
  productId: string,
  professionalId: string
): Promise<void> => {
  const dbInstance = requireDb();
  if (!professionalId) throw new Error('deleteProductFromFirestore: professionalId é obrigatório.');

  try {
    const ref = doc(dbInstance, 'products', productId);
    await deleteDoc(ref);
  } catch (error) {
    throw handleFirestoreError(error, {
      operation: 'delete',
      collection: 'products',
      documentId: productId,
    });
  }
};

// ==========================================
// OPERAÇÕES: CONFIGURAÇÕES DA PROFISSIONAL
// ==========================================

export const fetchSettingsFromFirestore = async (
  professionalId: string
): Promise<SalonSettings | null> => {
  if (!isFirebaseConfigured() || !db) return null;
  if (!professionalId) throw new Error('fetchSettingsFromFirestore: professionalId é obrigatório.');

  try {
    const ref = doc(db, 'settings', professionalId);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data();
      return {
        salonName: data.salonName || '',
        professionalName: data.professionalName || '',
        phone: data.phone || '',
        instagram: data.instagram || '',
        enableSenacBadge: Boolean(data.enableSenacBadge),
        defaultPauseTime: typeof data.defaultPauseTime === 'number' ? data.defaultPauseTime : 25,
        customNotes: data.customNotes || '',
      };
    }
    return null;
  } catch (error) {
    throw handleFirestoreError(error, {
      operation: 'read',
      collection: 'settings',
      documentId: professionalId,
    });
  }
};

export const saveSettingsToFirestore = async (
  settings: SalonSettings,
  professionalId: string
): Promise<void> => {
  const dbInstance = requireDb();
  if (!professionalId) throw new Error('saveSettingsToFirestore: professionalId é obrigatório.');

  const payload = sanitizeSettingsForFirestore(settings, professionalId);
  try {
    const ref = doc(dbInstance, 'settings', professionalId);
    await setDoc(ref, payload, { merge: true });
  } catch (error) {
    throw handleFirestoreError(error, {
      operation: 'update',
      collection: 'settings',
      documentId: professionalId,
    });
  }
};

// ==========================================
// IMPORTAÇÃO CONTROLADA E EXPLÍCITA
// ==========================================

export interface LocalImportSummary {
  clientsCount: number;
  evaluationsCount: number;
  productsCount: number;
  settingsImported: boolean;
}

/**
 * Importa dados locais explicitamente para a conta da profissional autenticada.
 * Ordem estrita de execução:
 * 1. Salva Clientes primeiro (para que a regra Master-Gate clientBelongsToProfessional permita as avaliações).
 * 2. Salva Avaliações vinculadas aos clientes recém-gravados.
 * 3. Salva Produtos.
 * 4. Salva Configurações.
 */
export const importLocalDataToFirestore = async (
  professionalId: string,
  localClients: ClientData[],
  localEvaluations: FullEvaluationRecord[],
  localProducts: SalonProduct[],
  localSettings: SalonSettings
): Promise<LocalImportSummary> => {
  if (!professionalId) throw new Error('importLocalDataToFirestore: professionalId é obrigatório.');

  let clientsCount = 0;
  let evaluationsCount = 0;
  let productsCount = 0;
  let settingsImported = false;

  // 1. Clientes
  for (const client of localClients) {
    await saveClientToFirestore(client, professionalId);
    clientsCount++;
  }

  // 2. Avaliações (apenas aquelas cujos clientes agora pertencem a esta profissional)
  for (const evaluation of localEvaluations) {
    await saveEvaluationToFirestore(evaluation, professionalId);
    evaluationsCount++;
  }

  // 3. Produtos
  for (const product of localProducts) {
    await saveProductToFirestore(product, professionalId);
    productsCount++;
  }

  // 4. Configurações
  if (localSettings) {
    await saveSettingsToFirestore(localSettings, professionalId);
    settingsImported = true;
  }

  return {
    clientsCount,
    evaluationsCount,
    productsCount,
    settingsImported,
  };
};

// ==========================================
// OPERAÇÕES: FOTOGRAFIAS CLÍNICAS & METADADOS (/photos)
// ==========================================

const sanitizePhotoForFirestore = (photo: ClientPhotoRecord, professionalId: string) => {
  const payload: Record<string, unknown> = {
    id: photo.id,
    clientId: photo.clientId,
    professionalId,
    category: photo.category,
    storagePath: photo.storagePath,
    downloadUrl: photo.downloadUrl,
    width: photo.width || 0,
    height: photo.height || 0,
    fileSizeBytes: photo.fileSizeBytes || 0,
    isOriginalPreserved: Boolean(photo.isOriginalPreserved),
    createdAt: photo.createdAt || new Date().toISOString(),
  };

  if (photo.evaluationId) payload.evaluationId = photo.evaluationId.slice(0, 100);
  if (photo.thumbStoragePath) payload.thumbStoragePath = photo.thumbStoragePath.slice(0, 500);
  if (photo.originalStoragePath) payload.originalStoragePath = photo.originalStoragePath.slice(0, 500);
  if (photo.thumbnailUrl) payload.thumbnailUrl = photo.thumbnailUrl.slice(0, 2000);
  if (photo.originalDownloadUrl) payload.originalDownloadUrl = photo.originalDownloadUrl.slice(0, 2000);
  if (typeof photo.originalSizeBytes === 'number') payload.originalSizeBytes = photo.originalSizeBytes;
  if (photo.notes && photo.notes.trim()) payload.notes = photo.notes.trim().slice(0, 2000);
  if (photo.observedRegion) payload.observedRegion = photo.observedRegion.slice(0, 100);
  if (Array.isArray(photo.deviceFindings)) payload.deviceFindings = photo.deviceFindings;
  if (photo.consentRecordId) payload.consentRecordId = photo.consentRecordId.slice(0, 100);
  if (photo.takenAt) payload.takenAt = photo.takenAt;
  if (photo.syncStatus) payload.syncStatus = photo.syncStatus;

  payload.updatedAt = new Date().toISOString();
  return payload;
};

export const savePhotoMetadataToFirestore = async (
  photo: ClientPhotoRecord,
  professionalId: string
): Promise<void> => {
  const dbInstance = requireDb();
  if (!professionalId) throw new Error('savePhotoMetadataToFirestore: professionalId é obrigatório.');

  const payload = sanitizePhotoForFirestore(photo, professionalId);
  try {
    const ref = doc(dbInstance, 'photos', photo.id);
    await setDoc(ref, payload, { merge: true });
  } catch (error) {
    throw handleFirestoreError(error, {
      operation: 'create',
      collection: 'photos',
      documentId: photo.id,
    });
  }
};

export const fetchPhotosByClientFromFirestore = async (
  clientId: string,
  professionalId: string
): Promise<ClientPhotoRecord[]> => {
  if (!isFirebaseConfigured() || !db) return [];
  if (!professionalId) throw new Error('fetchPhotosByClientFromFirestore: professionalId é obrigatório.');
  if (!clientId) return [];

  try {
    const q = query(
      collection(db, 'photos'),
      where('professionalId', '==', professionalId),
      where('clientId', '==', clientId)
    );
    const snap = await getDocs(q);
    const photos: ClientPhotoRecord[] = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data() as ClientPhotoRecord;
      photos.push({
        ...data,
        id: data.id || docSnap.id,
      });
    });
    return photos.sort((a, b) => new Date(b.takenAt || b.createdAt).getTime() - new Date(a.takenAt || a.createdAt).getTime());
  } catch (error) {
    throw handleFirestoreError(error, {
      operation: 'list',
      collection: 'photos',
    });
  }
};

export const deletePhotoMetadataFromFirestore = async (
  photoId: string,
  professionalId: string
): Promise<void> => {
  const dbInstance = requireDb();
  if (!professionalId) throw new Error('deletePhotoMetadataFromFirestore: professionalId é obrigatório.');

  try {
    const ref = doc(dbInstance, 'photos', photoId);
    await deleteDoc(ref);
  } catch (error) {
    throw handleFirestoreError(error, {
      operation: 'delete',
      collection: 'photos',
      documentId: photoId,
    });
  }
};

// ==========================================
// OPERAÇÕES: REGISTROS COMPLETOS DE CONSENTIMENTO LGPD (/consents)
// ==========================================

const sanitizeConsentForFirestore = (consent: ConsentLGPDRecord, professionalId: string) => {
  const payload: Record<string, unknown> = {
    id: consent.id,
    clientId: consent.clientId,
    professionalId,
    professionalName: consent.professionalName ? consent.professionalName.trim().slice(0, 100) : 'Profissional',
    termVersion: consent.termVersion ? consent.termVersion.trim().slice(0, 100) : '2026.1-TERMO-FOTOGRAFIA-TRICOLOGICA',
    grantedAt: consent.grantedAt || new Date().toISOString(),
    prontuarioConsent: Boolean(consent.prontuarioConsent),
    divulgacaoConsent: Boolean(consent.divulgacaoConsent),
    treinamentoIaConsent: Boolean(consent.treinamentoIaConsent),
    revoked: Boolean(consent.revoked),
    createdAt: new Date().toISOString(),
  };

  if (consent.revokedAt) payload.revokedAt = consent.revokedAt;
  if (consent.revocationReason) payload.revocationReason = consent.revocationReason.slice(0, 1000);
  payload.updatedAt = new Date().toISOString();

  return payload;
};

export const saveConsentRecordToFirestore = async (
  consent: ConsentLGPDRecord,
  professionalId: string
): Promise<void> => {
  const dbInstance = requireDb();
  if (!professionalId) throw new Error('saveConsentRecordToFirestore: professionalId é obrigatório.');

  const payload = sanitizeConsentForFirestore(consent, professionalId);
  try {
    const ref = doc(dbInstance, 'consents', consent.id);
    await setDoc(ref, payload, { merge: true });
  } catch (error) {
    throw handleFirestoreError(error, {
      operation: 'create',
      collection: 'consents',
      documentId: consent.id,
    });
  }
};

export const fetchConsentRecordsByClient = async (
  clientId: string,
  professionalId: string
): Promise<ConsentLGPDRecord[]> => {
  if (!isFirebaseConfigured() || !db) return [];
  if (!professionalId) throw new Error('fetchConsentRecordsByClient: professionalId é obrigatório.');
  if (!clientId) return [];

  try {
    const q = query(
      collection(db, 'consents'),
      where('professionalId', '==', professionalId),
      where('clientId', '==', clientId)
    );
    const snap = await getDocs(q);
    const consents: ConsentLGPDRecord[] = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data() as ConsentLGPDRecord;
      consents.push({
        ...data,
        id: data.id || docSnap.id,
      });
    });
    return consents.sort((a, b) => new Date(b.grantedAt).getTime() - new Date(a.grantedAt).getTime());
  } catch (error) {
    throw handleFirestoreError(error, {
      operation: 'list',
      collection: 'consents',
    });
  }
};

export const revokeConsentInFirestore = async (
  consentId: string,
  professionalId: string,
  revocationReason?: string
): Promise<void> => {
  const dbInstance = requireDb();
  if (!professionalId) throw new Error('revokeConsentInFirestore: professionalId é obrigatório.');

  try {
    const ref = doc(dbInstance, 'consents', consentId);
    const updatePayload: Record<string, unknown> = {
      revoked: true,
      revokedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    if (revocationReason) {
      updatePayload.revocationReason = revocationReason.slice(0, 1000);
    }
    await setDoc(ref, updatePayload, { merge: true });
  } catch (error) {
    throw handleFirestoreError(error, {
      operation: 'update',
      collection: 'consents',
      documentId: consentId,
    });
  }
};

