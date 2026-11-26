import * as Notifications from 'expo-notifications';
import * as Speech from 'expo-speech';
import { Platform } from 'react-native';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

export async function solicitarPermissaoNotificacoes() {
  if (Platform.OS === 'web') return false;

  const { status: existingStatus } = await Notifications.getPermissionsAsync();
  let finalStatus = existingStatus;

  if (existingStatus !== 'granted') {
    const { status } = await Notifications.requestPermissionsAsync();
    finalStatus = status;
  }

  if (finalStatus !== 'granted') {
    return false;
  }

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('zelo-alarmes', {
      name: 'Alarmes de Medicamentos e Tratamentos',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#0084C8',
      sound: 'default',
    });
  }

  return true;
}

export async function agendarAlarmeMedicamento(medicamento, userId = null) {
  const temPermissao = await solicitarPermissaoNotificacoes();
  if (!temPermissao) throw new Error('Permissão para notificações não concedida.');

  const horarios = Array.isArray(medicamento.horarios)
    ? medicamento.horarios
    : [medicamento.horario || '08:00'];
  const ids = [];

  for (const horario of horarios) {
    const match = String(horario).trim().match(/^([01]\d|2[0-3]):([0-5]\d)$/);
    if (!match) {
      console.warn('Horário de medicamento inválido; alarme ignorado:', horario);
      continue;
    }
    const hora = Number(match[1]);
    const minuto = Number(match[2]);

    const notificationId = await Notifications.scheduleNotificationAsync({
      content: {
        title: `⏰ Hora do Medicamento: ${medicamento.nome}`,
        body: `Dose: ${medicamento.dose || '1 comprimido'}. Toque para confirmar a ingestão.`,
        data: {
          medicamentoId: medicamento.id,
          userId,
          horarioAlarme: `${String(hora).padStart(2, '0')}:${String(minuto).padStart(2, '0')}`,
          tipo: 'MEDICAMENTO',
          foto: medicamento.imagem,
        },
        sound: 'default',
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DAILY,
        hour: hora,
        minute: minuto,
        channelId: 'zelo-alarmes',
      },
    });
    ids.push(notificationId);
  }

  if (!ids.length) throw new Error(`Nenhum horário válido para o medicamento ${medicamento.nome}.`);
  return ids;
}

export async function agendarAlarmeTratamento(tratamento) {
  const temPermissao = await solicitarPermissaoNotificacoes();
  if (!temPermissao) throw new Error('Permissão para notificações não concedida.');
  if (tratamento.confirmado) return null;

  const textoDataHora = String(tratamento.dataHora || '');
  const isoMatch = textoDataHora.match(/^(\d{4})-(\d{2})-(\d{2}).*?(\d{1,2}):(\d{2})/);
  const brMatch = textoDataHora.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4}).*?(\d{1,2}):(\d{2})/);
  const match = isoMatch
    ? [isoMatch[0], isoMatch[3], isoMatch[2], isoMatch[1], isoMatch[4], isoMatch[5]]
    : brMatch;
  if (!match) {
    console.warn(`Data/hora inválida; lembrete ignorado para: ${tratamento.titulo}.`);
    return null;
  }

  const data = new Date(
    Number(match[3]),
    Number(match[2]) - 1,
    Number(match[1]),
    Number(match[4]),
    Number(match[5])
  );
  if (
    data.getFullYear() !== Number(match[3])
    || data.getMonth() !== Number(match[2]) - 1
    || data.getDate() !== Number(match[1])
    || data.getHours() !== Number(match[4])
    || data.getMinutes() !== Number(match[5])
  ) {
    console.warn(`Data/hora inválida; lembrete ignorado para: ${tratamento.titulo}.`);
    return null;
  }
  if (data.getTime() <= Date.now()) return null;

  return Notifications.scheduleNotificationAsync({
    content: {
      title: `📅 Lembrete de Consulta/Tratamento: ${tratamento.titulo}`,
      body: `${tratamento.dataHora}${tratamento.local ? ` • Local: ${tratamento.local}` : ''}`,
      data: { tratamentoId: tratamento.id, tipo: 'TRATAMENTO' },
      sound: 'default',
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: data,
      channelId: 'zelo-alarmes',
    },
  });
}

export async function agendarAlertaIngestaoPendente(medicamento, userId, agendadoEm) {
  const temPermissao = await solicitarPermissaoNotificacoes();
  if (!temPermissao) throw new Error('Permissão para notificações não concedida.');

  return Notifications.scheduleNotificationAsync({
    content: {
      title: 'Dose ainda não confirmada',
      body: `A ingestão de ${medicamento.nome} não foi confirmada após 10 minutos.`,
      data: {
        medicamentoId: medicamento.id,
        userId,
        alertaId: `dose-alert-${medicamento.id}-${agendadoEm}`,
        agendadoEm,
        tipo: 'INGESTAO_PENDENTE',
      },
      sound: 'default',
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: new Date(Date.now() + 10 * 60 * 1000),
      channelId: 'zelo-alarmes',
    },
  });
}

/**
 * Reagenda todos os alarmes locais no dispositivo do usuário monitorado sempre que
 * o cuidador adicionar, editar ou remover remédios/tratamentos no Firestore.
 */
export async function sincronizarAlarmesLocais(medicamentos = [], tratamentos = [], userId = null) {
  if (Platform.OS === 'web') return;
  const temPermissao = await solicitarPermissaoNotificacoes();
  if (!temPermissao) throw new Error('Permissão para notificações não concedida.');

  await Notifications.cancelAllScheduledNotificationsAsync();
  const falhas = [];
  for (const med of medicamentos) {
    try {
      await agendarAlarmeMedicamento(med, userId);
    } catch (error) {
      falhas.push(error);
      console.error(`Falha ao agendar alarmes de ${med.nome}:`, error);
    }
  }
  for (const trat of tratamentos) {
    if (!trat.confirmado) {
      try {
        await agendarAlarmeTratamento(trat);
      } catch (error) {
        falhas.push(error);
        console.error(`Falha ao agendar lembrete de ${trat.titulo}:`, error);
      }
    }
  }
  if (falhas.length) {
    throw new Error(`${falhas.length} alarme(s) não puderam ser agendados.`);
  }
}

export async function cancelarAlarme(notificationId) {
  if (notificationId) {
    await Notifications.cancelScheduledNotificationAsync(notificationId);
  }
}

export function lerTextoEmVozAlta(texto) {
  if (!texto) return;

  Speech.stop();
  Speech.speak(texto, {
    language: 'pt-BR',
    pitch: 1.0,
    rate: 0.9,
  });
}

export function pararVoz() {
  Speech.stop();
}