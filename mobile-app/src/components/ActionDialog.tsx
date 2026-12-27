import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

type Props = {
  visible: boolean;
  title: string;
  message?: string;
  confirmText?: string;
  cancelText?: string;
  destructive?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
};
/** Accessible confirmation dialog; actions remain disabled while a request is in flight. */
export default function ActionDialog({ visible, title, message, confirmText = 'Continue', cancelText = 'Not now', destructive = false, busy = false, onConfirm, onClose }: Props) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={() => { if (!busy) onClose(); }} statusBarTranslucent>
      <View style={styles.overlay}>
        <View style={styles.panel} accessibilityViewIsModal>
          <Text accessibilityRole="header" style={styles.title}>{title}</Text>
          {!!message && <Text style={styles.message}>{message}</Text>}
          <View style={styles.actions}>
            <Pressable accessibilityRole="button" disabled={busy} onPress={onClose} style={[styles.button, styles.secondary]}>
              <Text style={styles.secondaryText}>{cancelText}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" disabled={busy} onPress={onConfirm} style={[styles.button, { backgroundColor: destructive ? '#B42318' : '#873C29', opacity: busy ? 0.6 : 1 }]}>
              <Text style={styles.primaryText}>{busy ? 'Please wait…' : confirmText}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}
const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(18,20,28,0.55)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  panel: { width: '100%', maxWidth: 420, backgroundColor: '#FFFFFF', borderRadius: 22, padding: 24, elevation: 10 },
  title: { fontSize: 21, fontWeight: '700', color: '#231F20', marginBottom: 10 },
  message: { fontSize: 15, lineHeight: 22, color: '#625B5B', marginBottom: 22 },
  actions: { flexDirection: 'row', gap: 10 },
  button: { flex: 1, minHeight: 48, borderRadius: 12, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 8 },
  secondary: { backgroundColor: '#F2EDEB' },
  secondaryText: { fontWeight: '700', color: '#4A3936' },
  primaryText: { fontWeight: '700', color: '#FFFFFF' },
});
