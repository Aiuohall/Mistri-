import {
  useContext,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type PropsWithChildren,
  type ReactNode,
} from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  Animated,
  BackHandler,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import type { RequestStatus } from './api';
import { useAppLocale } from './i18n/app-locale';

export const palette = {
  bg: '#F4F7F6',
  surface: '#FFFFFF',
  surfaceMuted: '#F7F9F8',
  ink: '#0B251E',
  primary: '#0F5C47',
  primaryPressed: '#0B4636',
  accent: '#10B981',
  accentPressed: '#059669',
  accentSoft: '#E8F8F2',
  accentBorder: '#A7F3D0',
  danger: '#E5482B',
  dangerSoft: '#FEF2F2',
  dangerBorder: '#FECACA',
  dangerText: '#B91C1C',
  warning: '#F59E0B',
  warningSoft: '#FFFBEB',
  warningBorder: '#FCD34D',
  warningText: '#92400E',
  infoSoft: '#EFF6FF',
  infoBorder: '#BFDBFE',
  infoText: '#1D4ED8',
  blue: '#1A73E8',
  text: '#111827',
  textSecondary: '#374151',
  textMuted: '#5B6672',
  border: '#E2E8E5',
  borderStrong: '#CBD5D0',
} as const;

export function useCopy() {
  return useAppLocale().t;
}

export type IconName = ComponentProps<typeof Ionicons>['name'];

export function Icon({
  name,
  size = 20,
  color = palette.primary,
}: {
  name: IconName;
  size?: number;
  color?: string;
}) {
  return (
    <Ionicons
      name={name}
      size={size}
      color={color}
      accessibilityElementsHidden
      importantForAccessibility="no"
    />
  );
}

/** Android's back button runs `onBack` while it is set, instead of leaving the app. */
export function useBackAction(onBack: (() => void) | null) {
  const latest = useRef(onBack);
  latest.current = onBack;
  const enabled = onBack !== null;
  useEffect(() => {
    if (!enabled || Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      latest.current?.();
      return true;
    });
    return () => sub.remove();
  }, [enabled]);
}

export type ButtonVariant =
  'primary' | 'accent' | 'secondary' | 'danger' | 'dangerOutline' | 'ghost';

const BUTTON_ICON_COLOR: Record<ButtonVariant, string> = {
  primary: '#FFFFFF',
  accent: '#FFFFFF',
  secondary: palette.text,
  danger: '#FFFFFF',
  dangerOutline: palette.dangerText,
  ghost: palette.primary,
};

export function Button({
  title,
  onPress,
  disabled = false,
  variant = 'primary',
  size = 'md',
  icon,
  style,
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  variant?: ButtonVariant;
  size?: 'md' | 'sm';
  icon?: IconName;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.buttonBase,
        size === 'sm' && styles.buttonSm,
        variant === 'primary' && styles.buttonPrimary,
        variant === 'accent' && styles.buttonAccent,
        variant === 'secondary' && styles.buttonSecondary,
        variant === 'danger' && styles.buttonDanger,
        variant === 'dangerOutline' && styles.buttonDangerOutline,
        variant === 'ghost' && styles.buttonGhost,
        pressed && !disabled && styles.buttonPressed,
        disabled && styles.buttonDisabled,
        style,
      ]}
    >
      {icon && (
        <Icon name={icon} size={size === 'sm' ? 16 : 19} color={BUTTON_ICON_COLOR[variant]} />
      )}
      <Text
        style={[
          styles.buttonTextBase,
          size === 'sm' && styles.buttonTextSm,
          variant === 'secondary' && styles.buttonTextDark,
          variant === 'dangerOutline' && styles.buttonTextDanger,
          variant === 'ghost' && styles.buttonTextGhost,
        ]}
      >
        {title}
      </Text>
    </Pressable>
  );
}

export function TabPill({
  title,
  active,
  badgeCount,
  onPress,
}: {
  title: string;
  active: boolean;
  badgeCount?: number;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.tabPill,
        active ? styles.tabPillActive : styles.tabPillInactive,
        pressed && styles.buttonPressed,
      ]}
    >
      <Text style={[styles.tabPillText, active && styles.tabPillTextActive]}>
        {badgeCount && badgeCount > 0 ? `${title} (${badgeCount})` : title}
      </Text>
    </Pressable>
  );
}

export type BottomNavItem = {
  key: string;
  icon: string;
  title: string;
  active: boolean;
  badgeCount?: number;
  onPress: () => void;
};

export function BottomNav({ items }: { items: BottomNavItem[] }) {
  return (
    <View style={styles.bottomNav}>
      {items.map((item) => (
        <Pressable
          key={item.key}
          accessibilityRole="button"
          accessibilityLabel={item.title}
          accessibilityState={{ selected: item.active }}
          onPress={item.onPress}
          style={({ pressed }) => [
            styles.bottomNavItem,
            item.active && styles.bottomNavItemActive,
            pressed && styles.buttonPressed,
          ]}
        >
          <View style={styles.bottomNavIconWrap}>
            <Text style={styles.bottomNavIcon}>{item.icon}</Text>
            {item.badgeCount !== undefined && item.badgeCount > 0 && (
              <View style={styles.bottomNavBadge}>
                <Text style={styles.bottomNavBadgeText}>
                  {item.badgeCount > 9 ? '9+' : item.badgeCount}
                </Text>
              </View>
            )}
          </View>
          <Text
            numberOfLines={1}
            style={[styles.bottomNavLabel, item.active && styles.bottomNavLabelActive]}
          >
            {item.title}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

export function SelectChip({
  title,
  selected,
  onPress,
}: {
  title: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        selected ? styles.chipSelected : styles.chipDefault,
        pressed && styles.buttonPressed,
      ]}
    >
      <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{title}</Text>
    </Pressable>
  );
}

export function Field({
  label,
  returnKeyType,
  secureTextEntry,
  ...props
}: TextInputProps & { label: string }) {
  const c = useCopy();
  const [revealed, setRevealed] = useState(false);
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View style={[styles.inputWrap, focused && styles.inputWrapFocused]}>
        <TextInput
          accessibilityLabel={label}
          placeholderTextColor={palette.textMuted}
          returnKeyType={returnKeyType ?? (props.multiline ? 'default' : 'done')}
          secureTextEntry={secureTextEntry && !revealed}
          style={[styles.input, props.multiline && styles.inputMultiline]}
          {...props}
          onFocus={(event) => {
            setFocused(true);
            props.onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            props.onBlur?.(event);
          }}
        />
        {secureTextEntry && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={c(revealed ? 'ui.hide_password' : 'ui.show_password')}
            hitSlop={8}
            onPress={() => setRevealed((value) => !value)}
            style={styles.inputReveal}
          >
            <Icon name={revealed ? 'eye-off-outline' : 'eye-outline'} color={palette.textMuted} />
          </Pressable>
        )}
      </View>
    </View>
  );
}

function useKeyboardVisible() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setVisible(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setVisible(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return visible;
}

/**
 * One page of the app. The header and footer stay put while the content scrolls.
 * The page always shrinks to the space above the keyboard, so every button can
 * be reached while typing. Android needs this too: it draws the app edge to edge
 * and no longer resizes the window when the keyboard opens.
 */
export function Screen({
  children,
  header,
  footer,
  pageKey,
}: PropsWithChildren<{ header?: ReactNode; footer?: ReactNode; pageKey?: string }>) {
  const insets = useContext(SafeAreaInsetsContext);
  const keyboardVisible = useKeyboardVisible();
  const topInset = insets ? insets.top : Platform.OS === 'ios' ? 44 : 16;
  const bottomInset = insets?.bottom ?? 0;
  const contentStyle = [
    styles.screen,
    {
      paddingBottom: footer ? 24 : Math.max(bottomInset + 24, 36),
      paddingLeft: Math.max(16, (insets?.left ?? 0) + 12),
      paddingRight: Math.max(16, (insets?.right ?? 0) + 12),
    },
  ];
  return (
    <KeyboardAvoidingView
      style={[
        styles.screenRoot,
        { paddingTop: topInset, backgroundColor: header ? palette.surface : palette.bg },
      ]}
      behavior="padding"
    >
      {header}
      <ScrollView
        key={pageKey}
        style={styles.screenRoot}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'none'}
        contentContainerStyle={contentStyle}
      >
        {children}
      </ScrollView>
      {footer && !keyboardVisible && (
        <View style={[styles.footer, { paddingBottom: Math.max(bottomInset, 8) }]}>{footer}</View>
      )}
    </KeyboardAvoidingView>
  );
}

export function ConfirmModal({
  visible,
  title,
  detail,
  confirmLabel,
  cancelLabel,
  confirmVariant = 'primary',
  disabled = false,
  onConfirm,
  onCancel,
}: {
  visible: boolean;
  title: string;
  detail?: string;
  confirmLabel: string;
  cancelLabel: string;
  confirmVariant?: ButtonVariant;
  disabled?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!visible) return null;
  return (
    <Modal
      transparent
      visible={visible}
      animationType="fade"
      statusBarTranslucent
      onRequestClose={disabled ? undefined : onCancel}
    >
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          <View style={styles.modalAccentBar} />
          <Text style={styles.modalTitle}>{title}</Text>
          {detail && <Text style={styles.modalDetail}>{detail}</Text>}
          <View style={styles.modalActions}>
            <Button
              title={cancelLabel}
              variant="secondary"
              disabled={disabled}
              style={styles.modalBtn}
              onPress={onCancel}
            />
            <Button
              title={confirmLabel}
              variant={confirmVariant}
              disabled={disabled}
              style={styles.modalBtn}
              onPress={onConfirm}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

export function Heading({ children }: PropsWithChildren) {
  return (
    <Text accessibilityRole="header" style={styles.heading}>
      {children}
    </Text>
  );
}

export function SectionTitle({
  title,
  subtitle,
  right,
}: {
  title: string;
  subtitle?: string;
  right?: ReactNode;
}) {
  return (
    <View style={styles.sectionHeader}>
      <View style={styles.sectionTitleWrap}>
        <Text accessibilityRole="header" style={styles.heading}>
          {title}
        </Text>
        {subtitle && <Text style={styles.subtitle}>{subtitle}</Text>}
      </View>
      {right}
    </View>
  );
}

export function Card({ children, style }: PropsWithChildren<{ style?: StyleProp<ViewStyle> }>) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Notice({ children }: PropsWithChildren) {
  return (
    <View style={styles.noticeBox}>
      <Icon name="alert-circle" color={palette.dangerText} />
      <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.notice}>
        {children}
      </Text>
    </View>
  );
}

export function InfoNotice({
  children,
  icon = 'information-circle',
}: PropsWithChildren<{ icon?: IconName }>) {
  return (
    <View style={styles.infoBox}>
      <Icon name={icon} />
      <View style={styles.infoBody}>{children}</View>
    </View>
  );
}

/** Shows its content for a while, fades it out, then calls `onDone` so it can be removed. */
export function FadeAway({
  children,
  after = 12_000,
  onDone,
}: PropsWithChildren<{ after?: number; onDone: () => void }>) {
  const opacity = useRef(new Animated.Value(1)).current;
  const latest = useRef(onDone);
  latest.current = onDone;
  useEffect(() => {
    const fade = Animated.timing(opacity, {
      toValue: 0,
      duration: 700,
      delay: after,
      useNativeDriver: Platform.OS !== 'web',
    });
    fade.start(({ finished }) => {
      if (finished) latest.current();
    });
    return () => fade.stop();
  }, [after, opacity]);
  return <Animated.View style={{ opacity }}>{children}</Animated.View>;
}

const STATUS_STYLE: Record<RequestStatus, { bg: string; border: string; text: string }> = {
  open: { bg: palette.warningSoft, border: palette.warningBorder, text: palette.warningText },
  assigned: { bg: palette.infoSoft, border: palette.infoBorder, text: palette.infoText },
  en_route: { bg: palette.accentSoft, border: palette.accentBorder, text: palette.primary },
  arrived: { bg: '#EEF2FF', border: '#C7D2FE', text: '#3730A3' },
  in_progress: { bg: palette.accentSoft, border: palette.accent, text: palette.primary },
  completed: { bg: palette.accentSoft, border: palette.accentBorder, text: palette.primary },
  paid: { bg: '#DCFCE7', border: '#86EFAC', text: '#166534' },
  cancelled: { bg: palette.dangerSoft, border: palette.dangerBorder, text: palette.dangerText },
};

export function StatusBadge({ status, label }: { status: RequestStatus; label: string }) {
  const tone = STATUS_STYLE[status] ?? STATUS_STYLE.open;
  return (
    <View style={[styles.statusBadge, { backgroundColor: tone.bg, borderColor: tone.border }]}>
      <View style={[styles.statusDot, { backgroundColor: tone.text }]} />
      <Text style={[styles.statusBadgeText, { color: tone.text }]}>{label}</Text>
    </View>
  );
}

const STEP_ORDER: RequestStatus[] = ['assigned', 'en_route', 'arrived', 'in_progress', 'completed'];

export function JobProgressStepper({
  status,
  labels,
}: {
  status: RequestStatus;
  labels: [string, string, string, string, string];
}) {
  const activeIndex = status === 'paid' ? STEP_ORDER.length : STEP_ORDER.indexOf(status);
  if (activeIndex < 0) return null;
  return (
    <View style={styles.stepperWrap}>
      <View style={styles.stepperTrack}>
        {STEP_ORDER.map((step, index) => {
          const done = index <= activeIndex;
          return (
            <View key={step} style={styles.stepperItem}>
              <View style={styles.stepperDotRow}>
                {index > 0 && (
                  <View
                    style={[styles.stepperLine, index <= activeIndex && styles.stepperLineActive]}
                  />
                )}
                <View style={[styles.stepperDot, done && styles.stepperDotActive]} />
                {index < STEP_ORDER.length - 1 && (
                  <View
                    style={[styles.stepperLine, index < activeIndex && styles.stepperLineActive]}
                  />
                )}
              </View>
              <Text
                numberOfLines={1}
                style={[styles.stepperLabel, done && styles.stepperLabelActive]}
              >
                {labels[index]}
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

export const styles = StyleSheet.create({
  screenRoot: {
    flex: 1,
    backgroundColor: palette.bg,
  },
  screen: {
    paddingHorizontal: 16,
    paddingTop: 48,
    paddingBottom: 40,
    gap: 14,
    maxWidth: 640,
    width: '100%',
    alignSelf: 'center',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  sectionTitleWrap: {
    flex: 1,
    gap: 2,
  },
  heading: {
    fontSize: 20,
    fontWeight: '800',
    color: palette.text,
    letterSpacing: -0.3,
  },
  subtitle: {
    fontSize: 13,
    color: palette.textMuted,
    lineHeight: 18,
  },
  buttonBase: {
    paddingVertical: 13,
    paddingHorizontal: 18,
    minHeight: 50,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonSm: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    minHeight: 40,
    borderRadius: 10,
  },
  buttonPrimary: {
    backgroundColor: palette.primary,
  },
  buttonAccent: {
    backgroundColor: palette.accentPressed,
  },
  buttonSecondary: {
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.borderStrong,
  },
  buttonDanger: {
    backgroundColor: palette.danger,
  },
  buttonDangerOutline: {
    backgroundColor: palette.dangerSoft,
    borderWidth: 1,
    borderColor: palette.dangerBorder,
  },
  buttonGhost: {
    backgroundColor: 'transparent',
    minHeight: 38,
    paddingVertical: 8,
  },
  buttonPressed: {
    opacity: 0.85,
  },
  buttonDisabled: {
    opacity: 0.45,
  },
  buttonTextBase: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
    textAlign: 'center',
  },
  buttonTextSm: {
    fontSize: 13,
  },
  buttonTextDark: {
    color: palette.text,
  },
  buttonTextDanger: {
    color: palette.dangerText,
  },
  buttonTextGhost: {
    color: palette.primary,
  },
  tabRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  tabPill: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    borderWidth: 1,
  },
  tabPillActive: {
    backgroundColor: palette.primary,
    borderColor: palette.primary,
  },
  tabPillInactive: {
    backgroundColor: palette.surface,
    borderColor: palette.border,
  },
  tabPillText: {
    fontSize: 13,
    fontWeight: '700',
    color: palette.textSecondary,
    flexDirection: 'row',
    gap: 8,
  },
  tabPillTextActive: {
    color: '#FFFFFF',
  },
  bottomNav: {
    flexDirection: 'row',
    alignItems: 'stretch',
    justifyContent: 'space-between',
    gap: 6,
    backgroundColor: palette.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: palette.border,
    padding: 6,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06,
    shadowRadius: 12,
    elevation: 3,
  },
  bottomNavItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: 4,
    borderRadius: 13,
    gap: 3,
  },
  bottomNavItemActive: {
    backgroundColor: palette.accentSoft,
  },
  bottomNavIconWrap: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bottomNavIcon: {
    fontSize: 18,
  },
  bottomNavBadge: {
    position: 'absolute',
    top: -5,
    right: -11,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: palette.danger,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  bottomNavBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
  },
  bottomNavLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: palette.textMuted,
    textAlign: 'center',
  },
  bottomNavLabelActive: {
    color: palette.primary,
    fontWeight: '800',
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1.5,
  },
  chipDefault: {
    backgroundColor: palette.surfaceMuted,
    borderColor: palette.border,
  },
  chipSelected: {
    backgroundColor: palette.accentSoft,
    borderColor: palette.accent,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '600',
    color: palette.textSecondary,
  },
  chipTextSelected: {
    color: palette.primary,
    fontWeight: '700',
  },
  field: {
    gap: 6,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: palette.textSecondary,
  },
  input: {
    flex: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 50,
    fontSize: 16,
    color: palette.text,
  },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.borderStrong,
    borderRadius: 12,
  },
  inputWrapFocused: {
    borderColor: palette.primary,
  },
  inputReveal: {
    paddingHorizontal: 14,
    alignSelf: 'stretch',
    justifyContent: 'center',
  },
  inputMultiline: {
    minHeight: 84,
    textAlignVertical: 'top',
  },
  noticeBox: {
    flexDirection: 'row',
    gap: 10,
    backgroundColor: palette.dangerSoft,
    borderWidth: 1,
    borderColor: palette.dangerBorder,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  notice: {
    flex: 1,
    color: palette.dangerText,
    fontSize: 14,
    lineHeight: 20,
  },
  card: {
    backgroundColor: palette.surface,
    padding: 16,
    gap: 12,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: 14,
  },
  infoBox: {
    flexDirection: 'row',
    gap: 10,
    backgroundColor: palette.accentSoft,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  infoBody: {
    flex: 1,
    gap: 8,
  },
  infoText: {
    color: palette.primary,
    fontSize: 14,
    lineHeight: 20,
  },
  footer: {
    backgroundColor: palette.surface,
    borderTopWidth: 1,
    borderTopColor: palette.border,
    paddingTop: 6,
    paddingHorizontal: 6,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  mutedText: {
    fontSize: 13,
    color: palette.textMuted,
    lineHeight: 18,
  },
  bodyText: {
    fontSize: 14,
    color: palette.textSecondary,
    lineHeight: 20,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: palette.text,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusBadgeText: {
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'capitalize',
  },
  stepperWrap: {
    paddingVertical: 6,
  },
  stepperTrack: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  stepperItem: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
  },
  stepperDotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    justifyContent: 'center',
  },
  stepperDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: palette.borderStrong,
  },
  stepperDotActive: {
    backgroundColor: palette.accent,
  },
  stepperLine: {
    flex: 1,
    height: 2,
    backgroundColor: palette.border,
  },
  stepperLineActive: {
    backgroundColor: palette.accent,
  },
  stepperLabel: {
    fontSize: 10,
    fontWeight: '600',
    color: palette.textMuted,
    textAlign: 'center',
  },
  stepperLabelActive: {
    color: palette.primary,
    fontWeight: '700',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalCard: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: palette.surface,
    borderRadius: 24,
    padding: 22,
    gap: 14,
    borderWidth: 1,
    borderColor: palette.border,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.2,
    shadowRadius: 24,
    elevation: 8,
  },
  modalAccentBar: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: palette.accent,
    alignSelf: 'center',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: palette.text,
    textAlign: 'center',
  },
  modalDetail: {
    fontSize: 14,
    fontWeight: '600',
    color: palette.textMuted,
    textAlign: 'center',
  },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  modalBtn: {
    flex: 1,
  },
});
