import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { InkButton } from './InkButton';
import { YomuText } from './YomuText';
import { useYomuTheme } from '@/theme/theme';

type Props = {
  visible: boolean;
  title?: string;
  message?: string;
  busy?: boolean;
  onCancel: () => void;
  onSubmit: (password: string) => void;
};

export function PasswordPrompt({
  visible,
  title = 'Password protected archive',
  message = 'Enter the password supplied with this comic. Yomu uses it only to open the local archive.',
  busy = false,
  onCancel,
  onSubmit,
}: Props) {
  const { colors } = useYomuTheme();
  const [password, setPassword] = useState('');

  useEffect(() => {
    if (visible) setPassword('');
  }, [visible]);

  const submit = () => {
    const value = password.trim();
    if (value) onSubmit(value);
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onCancel}
    >
      <View style={styles.scrim}>
        <View
          style={[
            styles.card,
            { backgroundColor: colors.elevated, borderColor: colors.line },
          ]}
        >
          <YomuText variant="title">{title}</YomuText>
          <YomuText muted style={styles.message}>
            {message}
          </YomuText>
          <TextInput
            autoFocus
            value={password}
            onChangeText={setPassword}
            onSubmitEditing={submit}
            placeholder="Archive password"
            placeholderTextColor={colors.faintInk}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            style={[
              styles.input,
              { color: colors.ink, borderColor: colors.line },
            ]}
          />
          <View style={styles.actions}>
            <Pressable onPress={onCancel} disabled={busy} style={styles.cancel}>
              <YomuText variant="label" style={{ color: colors.secondaryInk }}>
                Cancel
              </YomuText>
            </Pressable>
            <InkButton
              label="Open archive"
              icon="lock-open-outline"
              onPress={submit}
              loading={busy}
              disabled={!password.trim()}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,.62)',
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    borderRadius: 22,
    borderWidth: 1,
    padding: 22,
    gap: 14,
  },
  message: { lineHeight: 21 },
  input: {
    minHeight: 50,
    borderWidth: 1,
    borderRadius: 13,
    paddingHorizontal: 14,
    fontSize: 16,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 12,
  },
  cancel: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
});
