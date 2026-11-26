import React, { useEffect, useRef, useState } from 'react';
import {
  Modal,
  View,
  Image,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
} from 'react-native';
import Text from './AppText';
import { COLORS, FONTS, SPACING } from '../theme';
import {
  agendarAlertaIngestaoPendente,
  cancelarAlarme,
  lerTextoEmVozAlta,
  pararVoz,
} from './NotificationService';
import { db } from '../firebase';
import { doc, updateDoc, collection, setDoc, serverTimestamp } from 'firebase/firestore';

export default function ConfirmacaoIngestaoModal({
  visible = false,
  medicamento = null,
  userId = null,
  cuidadorUid = null,
  onClose = () => {},
  onConfirmado = () => {},
}) {
  const [processando, setProcessando] = useState(false);
  const timer10MinRef = useRef(null);
  const alertaAgendadoRef = useRef(null);
  const medicamentoMonitoradoRef = useRef(null);
  const alertaEnviadoRef = useRef(false);
  const alertaIdRef = useRef(null);

  useEffect(() => {
    if (!visible || !medicamento || !userId) {
      if (!visible) {
        pararVoz();
        if (alertaEnviadoRef.current) medicamentoMonitoradoRef.current = null;
      }
      return;
    }

    if (medicamentoMonitoradoRef.current === medicamento.id) return;
    if (timer10MinRef.current) clearTimeout(timer10MinRef.current);
    if (alertaAgendadoRef.current) {
      cancelarAlarme(alertaAgendadoRef.current).catch((error) => {
        console.error('Falha ao cancelar alerta anterior:', error);
      });
    }

    medicamentoMonitoradoRef.current = medicamento.id;
    alertaEnviadoRef.current = false;
    const agendadoEm = Date.now();
    alertaIdRef.current = `dose-alert-${medicamento.id}-${agendadoEm}`;
    lerTextoEmVozAlta(
      `Atenção. Hora de tomar o medicamento ${medicamento.nome}. Dose: ${medicamento.dose || '1 comprimido'}. Por favor, confirme a ingestão.`
    );

    agendarAlertaIngestaoPendente(medicamento, userId, agendadoEm)
      .then((notificationId) => {
        if (medicamentoMonitoradoRef.current === medicamento.id && !alertaEnviadoRef.current) {
          alertaAgendadoRef.current = notificationId;
        } else {
          return cancelarAlarme(notificationId);
        }
        return undefined;
      })
      .catch((error) => {
        console.error('Falha ao agendar alerta de dose não confirmada:', error);
        Alert.alert(
          'Alerta não agendado',
          'Não foi possível agendar o aviso de dose não confirmada. Verifique as permissões de notificações e alarmes.'
        );
      });

    timer10MinRef.current = setTimeout(() => {
      if (alertaEnviadoRef.current || medicamentoMonitoradoRef.current !== medicamento.id) return;
      alertaEnviadoRef.current = true;
      enviarAlertaCuidadorNaoIngerido(medicamento, userId, alertaIdRef.current);
    }, 10 * 60 * 1000);
  }, [visible, medicamento, userId]);

  useEffect(() => () => {
    pararVoz();
    if (timer10MinRef.current) clearTimeout(timer10MinRef.current);
  }, []);

  const enviarAlertaCuidadorNaoIngerido = async (medicamentoAlvo, userIdAlvo, alertaId) => {
    try {
      await setDoc(doc(db, 'users', userIdAlvo, 'anotacoes', alertaId), {
        titulo: `⚠️ ALERTA: Medicação Não Confirmada`,
        descricao: `O usuário não confirmou a ingestão do medicamento "${medicamentoAlvo.nome}" dentro do prazo limite de 10 minutos (${medicamentoAlvo.horario || 'horário agendado'}).`,
        createdAt: serverTimestamp(),
      }, { merge: true });
    } catch (error) {
      console.error('Falha ao registrar alerta de dose não confirmada:', error);
      Alert.alert('Erro', 'O aviso local foi emitido, mas não foi possível registrar a anotação para o cuidador.');
    }
  };

  const handleConfirmar = async () => {
    if (!medicamento || !userId) {
      onClose();
      return;
    }

    setProcessando(true);
    pararVoz();
    if (timer10MinRef.current) clearTimeout(timer10MinRef.current);

    try {
      const qtdAtual = parseInt(medicamento.quantidade || '0', 10);
      const novaQtd = Math.max(0, qtdAtual - 1);
      const estoqueMinimo = parseInt(medicamento.estoqueMinimo || '3', 10);

      const medRef = doc(db, 'users', userId, 'medicamentos', medicamento.id);
      await updateDoc(medRef, {
        quantidade: novaQtd.toString(),
        ultimaIngestao: new Date().toISOString(),
      });

      alertaEnviadoRef.current = true;
      medicamentoMonitoradoRef.current = medicamento.id;
      if (alertaAgendadoRef.current) {
        cancelarAlarme(alertaAgendadoRef.current).catch((error) => {
          console.error('Ingestão registrada, mas falhou ao cancelar o alerta:', error);
        });
        alertaAgendadoRef.current = null;
      }

      lerTextoEmVozAlta(`Ingestão de ${medicamento.nome} confirmada com sucesso.`);

      let falhaAoSalvarAlertaEstoque = false;
      if (novaQtd <= estoqueMinimo) {
        try {
          await addDoc(collection(db, 'users', userId, 'anotacoes'), {
            titulo: `📦 ALERTA DE ESTOQUE: ${medicamento.nome}`,
            descricao: `A quantidade em estoque de "${medicamento.nome}" atingiu o nível crítico (${novaQtd} unidades restantes). Necessário reabastecer.`,
            createdAt: serverTimestamp(),
          });
        } catch (error) {
          falhaAoSalvarAlertaEstoque = true;
          console.error('Dose confirmada, mas falhou ao registrar alerta de estoque:', error);
        }
      }

      if (falhaAoSalvarAlertaEstoque) {
        Alert.alert(
          'Dose confirmada',
          'A ingestão foi registrada, mas não foi possível salvar o alerta de estoque baixo.'
        );
      } else if (novaQtd <= estoqueMinimo) {
        Alert.alert(
          'Estoque Baixo',
          `A quantidade de ${medicamento.nome} atingiu o limite mínimo de segurança (${novaQtd} restantes). Um aviso foi gerado para o reabastecimento.`
        );
      } else {
        Alert.alert('Medicação Confirmada', `Dose registrada. Restam ${novaQtd} unidades no estoque.`);
      }
      onConfirmado?.();
      onClose();
    } catch (error) {
      console.error('Falha ao registrar ingestão:', error);
      Alert.alert('Erro', 'Não foi possível registrar a ingestão. Verifique a conexão e tente novamente.');
    } finally {
      setProcessando(false);
    }
  };

  if (!medicamento) return null;

  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.modalCard}>
          <Text style={styles.headerBadge}>⏰ HORA DA MEDICAÇÃO</Text>

          {/* Fotografia em destaque do remédio (RF015) */}
          <View style={styles.imageBox}>
            <Image
              source={{
                uri: medicamento.imagem || 'https://cdn-icons-png.flaticon.com/512/883/883407.png',
              }}
              style={styles.medImage}
              resizeMode="contain"
            />
          </View>

          <Text style={styles.medTitle}>{medicamento.nome}</Text>
          <Text style={styles.medDose}>Dose: {medicamento.dose || '1 comprimido'}</Text>
          <Text style={styles.medTime}>Horário: {medicamento.horario || 'Agendado'}</Text>

          {!!medicamento.observacao && (
            <View style={styles.obsBox}>
              <Text style={styles.obsText}>Obs: {medicamento.observacao}</Text>
            </View>
          )}

          {/* Botão de Ouvir novamente (RNF003) */}
          <TouchableOpacity
            style={styles.audioButton}
            onPress={() => lerTextoEmVozAlta(`Medicamento ${medicamento.nome}. Dose: ${medicamento.dose}.`)}
          >
            <Text style={styles.audioText}>🔊 Ouvir Instruções</Text>
          </TouchableOpacity>

          {/* Botão Principal de Confirmação (RF010, RF013) */}
          <TouchableOpacity
            style={[styles.confirmButton, processando && styles.buttonDisabled]}
            onPress={handleConfirmar}
            disabled={processando}
            activeOpacity={0.8}
          >
            {processando ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.confirmButtonText}>✓ CONFIRMAR INGESTÃO</Text>
            )}
          </TouchableOpacity>

          <TouchableOpacity style={styles.cancelButton} onPress={onClose}>
            <Text style={styles.cancelText}>Lembrar mais tarde</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 30, 50, 0.75)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.md || 16,
  },
  modalCard: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 20,
    alignItems: 'center',
    borderWidth: 2,
    borderColor: COLORS.inputBorder,
  },
  headerBadge: {
    backgroundColor: '#E0F2FE',
    color: COLORS.primaryBlue,
    fontSize: 14,
    fontWeight: FONTS.bold,
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderRadius: 12,
    marginBottom: 16,
  },
  imageBox: {
    width: 140,
    height: 140,
    borderRadius: 20,
    backgroundColor: '#F4FBFE',
    borderWidth: 2,
    borderColor: COLORS.inputBorder,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  medImage: { width: 110, height: 110 },
  medTitle: { fontFamily: FONTS.heading, fontSize: 26, fontWeight: FONTS.bold, color: COLORS.primaryBlue, textAlign: 'center' },
  medDose: { fontSize: 18, fontWeight: FONTS.medium, color: COLORS.textDark, marginTop: 4 },
  medTime: { fontSize: 16, color: COLORS.secondaryGreen, fontWeight: FONTS.bold, marginTop: 2 },
  obsBox: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FCD34D',
    borderRadius: 12,
    padding: 10,
    width: '100%',
    marginVertical: 12,
  },
  obsText: { color: '#92400E', fontSize: 14, textAlign: 'center' },
  audioButton: {
    paddingVertical: 8,
    paddingHorizontal: 16,
    backgroundColor: '#F0F9FF',
    borderRadius: 12,
    marginBottom: 16,
  },
  audioText: { color: COLORS.primaryBlue, fontSize: 14, fontWeight: FONTS.medium },
  confirmButton: {
    backgroundColor: COLORS.secondaryGreen,
    borderRadius: 16,
    height: 56,
    width: '100%',
    justifyContent: 'center',
    alignItems: 'center',
  },
  confirmButtonText: { color: '#FFFFFF', fontSize: 20, fontWeight: FONTS.bold },
  buttonDisabled: { opacity: 0.6 },
  cancelButton: { marginTop: 14, paddingVertical: 8 },
  cancelText: { color: COLORS.textMuted, fontSize: 15, fontWeight: FONTS.medium },
});