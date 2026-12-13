import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { ApiError, type Job, type createApi } from './api';
import { useJobUpdate } from './job-updates';
import {
  Button,
  Card,
  Field,
  Heading,
  Notice,
  SectionTitle,
  SelectChip,
  palette,
  styles,
  useCopy,
} from './ui';

type Api = ReturnType<typeof createApi>;
type Quote = {
  id: string;
  version: number;
  amount: number;
  fee: number;
  accepted_at: string | null;
};
type Pricing = { current: Quote | null; accepted: Quote | null; needsTopup: boolean };
type Topup = {
  id: string;
  reference: string;
  amount: number;
  status: 'pending' | 'approved' | 'rejected';
};
type Entry = { id: string; amount: number; kind: 'commission' | 'refund' | 'topup' };
type WalletState = { balance: string; reserved: string; entries: Entry[]; topups: Topup[] };

const QUICK_QUOTES = ['300', '500', '750', '850', '1000'] as const;
const QUICK_TOPUPS = ['200', '500', '1000'] as const;

export function poisha(input: string) {
  const normalized = input
    .trim()
    .replace(/[০-৯]/g, (digit) => String(digit.charCodeAt(0) - '০'.charCodeAt(0)));
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(normalized)) return null;
  const [whole, fraction = ''] = normalized.split('.');
  const amount = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return amount > 0 && amount <= 100000000 ? amount : null;
}
function taka(amount: string | number) {
  const digits = String(amount).replace(/^-/, '').padStart(3, '0');
  return (
    (String(amount).startsWith('-') ? '−' : '') + '৳' + digits.slice(0, -2) + '.' + digits.slice(-2)
  );
}
function isQuote(value: unknown): value is Quote | null {
  if (value === null) return true;
  const q = value as Quote | undefined;
  return (
    !!q &&
    typeof q.id === 'string' &&
    Number.isInteger(q.version) &&
    q.version > 0 &&
    Number.isInteger(q.amount) &&
    q.amount > 0 &&
    Number.isInteger(q.fee) &&
    q.fee >= 0 &&
    (q.accepted_at === null || typeof q.accepted_at === 'string')
  );
}
function readPricing(value: unknown) {
  const p = value as Pricing | null;
  if (!p || !isQuote(p.current) || !isQuote(p.accepted) || typeof p.needsTopup !== 'boolean')
    throw new Error('Invalid pricing');
  return p;
}
function readWallet(value: unknown) {
  const w = value as WalletState | null;
  if (
    !w ||
    typeof w.balance !== 'string' ||
    !/^\d+$/.test(w.balance) ||
    typeof w.reserved !== 'string' ||
    !/^\d+$/.test(w.reserved) ||
    !Array.isArray(w.entries) ||
    !w.entries.every(
      (e) =>
        e &&
        typeof e.id === 'string' &&
        Number.isInteger(e.amount) &&
        ['commission', 'refund', 'topup'].includes(e.kind),
    ) ||
    !Array.isArray(w.topups) ||
    !w.topups.every(
      (t) =>
        t &&
        typeof t.id === 'string' &&
        typeof t.reference === 'string' &&
        Number.isInteger(t.amount) &&
        ['pending', 'approved', 'rejected'].includes(t.status),
    )
  )
    throw new Error('Invalid wallet');
  return w;
}
function useSnapshot<T>(api: Api, path: string, read: (v: unknown) => T) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const request = useRef(0);
  const reload = useCallback(async () => {
    const id = ++request.current;
    setLoading(true);
    setFailed(false);
    try {
      const next = read(await api(path));
      if (id === request.current) setData(next);
    } catch {
      if (id === request.current) {
        setData(null);
        setFailed(true);
      }
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, [api, path, read]);
  useEffect(() => {
    void reload();
    return () => {
      request.current++;
    };
  }, [reload]);
  return { data, loading, failed, reload };
}

export function JobPricing({
  job,
  api,
  role,
  onStart,
}: {
  job: Job;
  api: Api;
  role: 'customer' | 'mechanic';
  onStart?: () => void;
}) {
  const c = useCopy();
  const path = '/service-requests/' + encodeURIComponent(job.id);
  const { data, loading, failed, reload } = useSnapshot(api, path + '/pricing', readPricing);
  useJobUpdate(() => void reload(), job.id);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState<'error' | 'conflict' | null>(null);
  const amount = poisha(input);
  const active = ['assigned', 'en_route', 'arrived', 'in_progress'].includes(job.status);
  async function save() {
    if (!data || busy || loading) return;
    setBusy(true);
    setIssue(null);
    try {
      if (role === 'mechanic' && amount) {
        await api(path + '/quotes', { amount, version: (data.current?.version ?? 0) + 1 });
        setInput('');
      } else if (role === 'customer' && data.current) {
        await api(path + '/quotes/' + encodeURIComponent(data.current.id) + '/accept', {});
      }
    } catch (e) {
      setIssue(e instanceof ApiError && e.status === 409 ? 'conflict' : 'error');
    } finally {
      await reload();
      setBusy(false);
    }
  }
  return (
    <View style={settlementStyles.panel}>
      <View style={styles.rowBetween}>
        <Heading>{c('settlement.pricing')}</Heading>
        <Button
          title={c('settlement.refresh_quote')}
          variant="secondary"
          size="sm"
          disabled={busy || loading}
          onPress={() => {
            setIssue(null);
            void reload();
          }}
        />
      </View>
      {data?.accepted && (
        <View style={settlementStyles.agreedBox}>
          <Text style={settlementStyles.agreedAmount}>
            {c('settlement.cash')} {taka(data.accepted.amount)}
          </Text>
          <Text style={settlementStyles.feeText}>
            {c('settlement.commission')} {taka(data.accepted.fee)}
          </Text>
        </View>
      )}
      {data && !data.accepted && <Text style={styles.mutedText}>{c('settlement.unagreed')}</Text>}
      {active && data?.current && !data.current.accepted_at && (
        <View style={settlementStyles.proposalBox}>
          <Text style={settlementStyles.proposalAmount}>
            {c('settlement.proposed')} #{data.current.version} · {taka(data.current.amount)}
          </Text>
          <Text style={settlementStyles.feeText}>
            {c('settlement.commission')} {taka(data.current.fee)}
          </Text>
          {role === 'customer' && (
            <Button
              title={c('settlement.accept')}
              variant="accent"
              disabled={busy || loading}
              onPress={() => void save()}
            />
          )}
        </View>
      )}
      {active && data && role === 'mechanic' && (
        <View style={settlementStyles.proposeForm}>
          <Text style={styles.fieldLabel}>{c('ui.quick_price_label')}</Text>
          <View style={styles.chipRow}>
            {QUICK_QUOTES.map((preset) => (
              <SelectChip
                key={preset}
                title={`৳${preset}`}
                selected={input === preset}
                onPress={() => setInput(preset)}
              />
            ))}
          </View>
          <Field
            label={c('settlement.amount')}
            value={input}
            onChangeText={setInput}
            editable={!busy}
            keyboardType="decimal-pad"
          />
          <Button
            title={c('settlement.propose')}
            variant="primary"
            disabled={!amount || busy || loading}
            onPress={() => void save()}
          />
        </View>
      )}
      {active && data?.needsTopup && (
        <Notice>{c(role === 'mechanic' ? 'settlement.fund' : 'settlement.wait')}</Notice>
      )}
      {onStart && (
        <Button
          title={c('mechanic.action_start_service')}
          variant="accent"
          disabled={busy || loading || !data?.current?.accepted_at || data.needsTopup}
          onPress={onStart}
        />
      )}
      {(failed || issue) && (
        <Notice>{c(issue === 'conflict' ? 'settlement.conflict' : 'engagement.error')}</Notice>
      )}
    </View>
  );
}

export function Wallet({ api }: { api: Api }) {
  const c = useCopy();
  const { data, loading, failed, reload } = useSnapshot(api, '/wallet/me', readWallet);
  const [input, setInput] = useState('');
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState<'duplicate' | 'error' | null>(null);
  const amount = poisha(input);
  const validReference = /^[a-z0-9]{6,40}$/i.test(reference.trim());
  async function submit() {
    if (!amount || !validReference || busy) return;
    setBusy(true);
    setIssue(null);
    try {
      await api('/wallet/me/topups', { amount, reference: reference.trim().toUpperCase() });
      setInput('');
      setReference('');
    } catch (e) {
      setIssue(e instanceof ApiError && e.status === 409 ? 'duplicate' : 'error');
    } finally {
      await reload();
      setBusy(false);
    }
  }
  return (
    <>
      <SectionTitle
        title={c('settlement.wallet')}
        right={
          <Button
            title={c('settlement.refresh_wallet')}
            variant="secondary"
            size="sm"
            disabled={loading || busy}
            onPress={() => void reload()}
          />
        }
      />
      {data && (
        <>
          <Card style={settlementStyles.walletHero}>
            <Text style={settlementStyles.walletHeroBalance}>
              {c('settlement.balance')} {taka(data.balance)}
            </Text>
            <View style={settlementStyles.walletReservedPill}>
              <Text style={settlementStyles.walletReservedText}>
                {c('settlement.reserved')} {taka(data.reserved)}
              </Text>
            </View>
          </Card>

          <Card>
            <View style={styles.chipRow}>
              {QUICK_TOPUPS.map((preset) => (
                <SelectChip
                  key={preset}
                  title={`৳${preset}`}
                  selected={input === preset}
                  onPress={() => setInput(preset)}
                />
              ))}
            </View>
            <Field
              label={c('settlement.amount')}
              value={input}
              onChangeText={setInput}
              keyboardType="decimal-pad"
              editable={!busy}
            />
            <Field
              label={c('settlement.reference')}
              value={reference}
              onChangeText={setReference}
              autoCapitalize="characters"
              editable={!busy}
              maxLength={40}
            />
            <Button
              title={c('settlement.submit')}
              variant="accent"
              disabled={!validReference || !amount || busy || loading}
              onPress={() => void submit()}
            />
          </Card>

          {data.topups.length > 0 && (
            <Card>
              {data.topups.map((t) => (
                <View key={t.id} style={settlementStyles.ledgerRow}>
                  <Text style={styles.bodyText}>
                    {t.reference} · {taka(t.amount)} · {c(`settlement.${t.status}`)}
                  </Text>
                </View>
              ))}
            </Card>
          )}

          {data.entries.length > 0 && (
            <Card>
              <Heading>{c('settlement.history')}</Heading>
              {data.entries.map((e) => (
                <View key={e.id} style={settlementStyles.ledgerRow}>
                  <Text style={styles.bodyText}>
                    {c(
                      e.kind === 'commission'
                        ? 'settlement.commission_debit'
                        : `settlement.${e.kind}`,
                    )}{' '}
                    · {taka(e.amount)}
                  </Text>
                </View>
              ))}
            </Card>
          )}
        </>
      )}
      {(failed || issue) && (
        <Notice>{c(issue === 'duplicate' ? 'settlement.duplicate' : 'engagement.error')}</Notice>
      )}
    </>
  );
}

const settlementStyles = StyleSheet.create({
  panel: {
    backgroundColor: palette.surfaceMuted,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: 16,
    padding: 14,
    gap: 12,
  },
  agreedBox: {
    backgroundColor: palette.accentSoft,
    borderWidth: 1,
    borderColor: palette.accentBorder,
    borderRadius: 12,
    padding: 12,
    gap: 4,
  },
  agreedAmount: {
    fontSize: 16,
    fontWeight: '800',
    color: palette.primary,
  },
  proposalBox: {
    backgroundColor: palette.surface,
    borderWidth: 1.5,
    borderColor: palette.accent,
    borderRadius: 14,
    padding: 12,
    gap: 8,
  },
  proposalAmount: {
    fontSize: 15,
    fontWeight: '800',
    color: palette.text,
  },
  feeText: {
    fontSize: 12,
    fontWeight: '600',
    color: palette.textMuted,
  },
  proposeForm: {
    gap: 10,
  },
  walletHero: {
    backgroundColor: palette.primary,
    borderColor: palette.primary,
    padding: 20,
    gap: 10,
  },
  walletHeroBalance: {
    color: '#FFFFFF',
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  walletReservedPill: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  walletReservedText: {
    color: '#ECFDF5',
    fontSize: 13,
    fontWeight: '600',
  },
  ledgerRow: {
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: palette.border,
  },
});
