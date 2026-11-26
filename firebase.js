import { getApp, getApps, initializeApp } from 'firebase/app';
import { getAuth, getReactNativePersistence, initializeAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import { Platform } from 'react-native';
import { getDownloadURL, getStorage, ref, uploadBytes } from 'firebase/storage';
import { File, UploadType } from 'expo-file-system';
import AsyncStorage from '@react-native-async-storage/async-storage';


const firebaseConfig = {
apiKey: "AIzaSyBxsvd8PA7qIqijCmsu925hSF4RbuoZ-Hc",
  authDomain: "zelo-projeto.firebaseapp.com",
  projectId: "zelo-projeto",
  storageBucket: "zelo-projeto.firebasestorage.app",
  messagingSenderId: "586527342856",
  appId: "1:586527342856:web:f20d891bdb30919a0aacbd",
  measurementId: "G-TC5V4131T7"
};

export const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
function initializeFirebaseAuth() {
  if (Platform.OS === 'web') {
    return getAuth(app);
  }

  try {
    return initializeAuth(app, {
      persistence: getReactNativePersistence(AsyncStorage),
    });
  } catch (error) {
    if (error.code === 'auth/already-initialized') {
      return getAuth(app);
    }
    throw error;
  }
}

export const auth = initializeFirebaseAuth();
export const db = getFirestore(app);
export const storage = getStorage(app);

export async function uploadImageToStorage(uri, objectPath, contentType = 'image/jpeg') {
  const storageRef = ref(storage, objectPath);

  if (Platform.OS === 'web') {
    const response = await fetch(uri);
    const blob = await response.blob();
    await uploadBytes(storageRef, blob, { contentType });
  } else {
    if (!auth.currentUser) {
      const error = new Error('Entre na sua conta para enviar a imagem.');
      error.code = 'storage/unauthenticated';
      throw error;
    }

    const bucket = app.options.storageBucket;
    if (!bucket) {
      const error = new Error('O bucket do Firebase Storage não está configurado.');
      error.code = 'storage/no-default-bucket';
      throw error;
    }

    const token = await auth.currentUser.getIdToken();
    const uploadUrl =
      `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(bucket)}/o`
      + `?uploadType=media&name=${encodeURIComponent(objectPath)}`;
    const result = await new File(uri).upload(uploadUrl, {
      httpMethod: 'POST',
      uploadType: UploadType.BINARY_CONTENT,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': contentType,
      },
    });

    if (result.status < 200 || result.status >= 300) {
      const error = new Error(`Firebase Storage respondeu ${result.status}: ${result.body}`);
      error.code = result.status === 401
        ? 'storage/unauthenticated'
        : result.status === 403
          ? 'storage/unauthorized'
          : result.status === 404
            ? 'storage/bucket-not-found'
            : 'storage/unknown';
      throw error;
    }
  }

  return getDownloadURL(storageRef);
}

export const analytics =
  Platform.OS === 'web'
    ? import('firebase/analytics')
        .then(async ({ getAnalytics, isSupported }) =>
          (await isSupported()) ? getAnalytics(app) : null,
        )
        .catch(() => null)
    : null;

export function getFirebaseErrorMessage(error) {
  const messages = {
    'auth/email-already-in-use': 'Este e-mail já está cadastrado.',
    'auth/invalid-credential': 'E-mail ou senha incorretos.',
    'auth/invalid-email': 'Informe um e-mail válido.',
    'auth/weak-password': 'A senha precisa ter pelo menos 6 caracteres.',
    'auth/operation-not-allowed': 'Ative o provedor E-mail/senha no Firebase Console > Authentication.',
    'auth/admin-restricted-operation': 'Ative o provedor E-mail/senha no Firebase Console > Authentication.',
    'auth/configuration-not-found': 'O Firebase Authentication não está configurado neste projeto. Ative o Authentication e o provedor E-mail/senha no Firebase Console.',
    'auth/invalid-api-key': 'A chave da API do Firebase é inválida. Confira a configuração do projeto.',
    'auth/requests-to-this-api-are-blocked': 'A chave do Firebase está bloqueada para esta API.',
    'auth/unauthorized-domain': 'Este domínio não está autorizado no Firebase Authentication.',
    'auth/network-request-failed': 'Sem conexão. Verifique a internet e tente novamente.',
    'auth/too-many-requests': 'Muitas tentativas. Aguarde um pouco e tente novamente.',
    'auth/user-not-found': 'Usuário não encontrado.',
    'auth/wrong-password': 'Senha incorreta.',
    'permission-denied': 'O Firestore recusou o acesso. Confira as regras de segurança.',
    'firestore/permission-denied': 'O Firestore recusou o acesso. Confira as regras de segurança.',
    'storage/unauthorized': 'O Firebase Storage recusou o acesso. Confira as regras de armazenamento.',
    'storage/unauthenticated': 'Entre na sua conta para enviar a imagem.',
    'storage/bucket-not-found': 'O bucket do Firebase Storage não foi encontrado. Confira a configuração do projeto.',
    'storage/no-default-bucket': 'O bucket do Firebase Storage não está configurado neste projeto.',
    'storage/retry-limit-exceeded': 'O upload excedeu o limite de tentativas. Verifique a conexão e tente novamente.',
    'failed-precondition': 'O Firestore não está configurado neste projeto Firebase.',
    'firestore/failed-precondition': 'O Firestore não está configurado neste projeto Firebase.',
    'not-found': 'O banco Firestore não foi encontrado.',
    'unavailable': 'Não foi possível conectar ao Firebase. Verifique sua conexão.',
    'firestore/unavailable': 'Não foi possível conectar ao Firebase. Verifique sua conexão.',
  };

  return (
    messages[error?.code] ||
    (error?.code
      ? `Erro do Firebase (${error.code})${error.message ? `: ${error.message}` : '.'}`
      : 'Não foi possível concluir a operação. Tente novamente.')
  );
}