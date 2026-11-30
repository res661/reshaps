import { useEffect, useRef, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  ArrowUpRight,
  Bell,
  Check,
  Clock,
  CreditCard,
  Gift,
  Globe,
  HelpCircle,
  Inbox,
  Landmark,
  Moon,
  Percent,
  Plus,
  ShieldCheck,
  Sparkles,
  Sun,
  User,
  Wallet,
  Zap,
} from 'lucide-react';
import {
  Avatar,
  Badge,
  BalanceHero,
  BottomSheet,
  Button,
  Cell,
  Checkbox,
  Chips,
  EmptyState,
  Input,
  PromoRow,
  QuickActions,
  RadioGroup,
  Screen,
  Section,
  Skeleton,
  Switch,
  useToast,
  type ChipItem,
  type RadioOption,
  type TileColor,
} from '../components';
import { useMainButton } from '../hooks/useMainButton';
import { applyPreviewTheme, getPreviewTheme, type PreviewTheme } from '../lib/theme';
import { confirmAction, getUser, haptic, isTelegram } from '../lib/telegram';
import styles from './DesignKit.module.css';

const FILTERS: ChipItem[] = [
  { id: 'all', label: 'Все' },
  { id: 'in', label: 'Пополнения' },
  { id: 'out', label: 'Выводы' },
  { id: 'bonus', label: 'Бонусы' },
];

const PAYOUT_OPTIONS: RadioOption[] = [
  { value: 'sbp', label: 'СБП' },
  { value: 'card', label: 'Карта' },
  { value: 'crypto', label: 'Крипта' },
];

interface PayoutMethod {
  id: string;
  title: string;
  note: string;
  icon: LucideIcon;
  color: TileColor;
}

const PAYOUT_METHODS: PayoutMethod[] = [
  { id: 'sbp', title: 'СБП', note: 'Без комиссии', icon: Landmark, color: 'blue' },
  { id: 'card', title: 'Карта', note: 'До 2 минут', icon: CreditCard, color: 'green' },
  { id: 'crypto', title: 'Крипта', note: 'USDT · TRC-20', icon: Wallet, color: 'purple' },
];

const SKELETON_ROWS = ['one', 'two', 'three'];

export function DesignKit() {
  const toast = useToast();
  const user = getUser();
  const previewAvailable = !isTelegram();

  const [theme, setTheme] = useState<PreviewTheme>(() => getPreviewTheme());
  const [primaryLoading, setPrimaryLoading] = useState(false);
  const [notifications, setNotifications] = useState(true);
  const [marketing, setMarketing] = useState(true);
  const [payout, setPayout] = useState('sbp');
  const [method, setMethod] = useState('sbp');
  const [amount, setAmount] = useState('');
  const [promo, setPromo] = useState('RESHAP');
  const [filter, setFilter] = useState('all');
  const [sheetOpen, setSheetOpen] = useState(false);
  const primaryTimer = useRef<number | undefined>(undefined);

  const userName = user
    ? [user.first_name, user.last_name].filter(Boolean).join(' ')
    : 'Гость';
  const userHandle = user?.username ? `@${user.username}` : 'Гость';

  useEffect(() => {
    if (previewAvailable) {
      applyPreviewTheme(theme);
    }
  }, [theme, previewAvailable]);

  useEffect(
    () => () => {
      window.clearTimeout(primaryTimer.current);
    },
    [],
  );

  const openSoon = (title: string) => {
    toast({ title, description: 'Экран появится позже' });
  };

  const runPrimary = () => {
    if (primaryLoading) return;
    haptic.tap();
    setPrimaryLoading(true);
    primaryTimer.current = window.setTimeout(() => {
      setPrimaryLoading(false);
      haptic.success();
      toast({
        title: 'Готово',
        description: 'Основное действие выполнено',
        tone: 'success',
      });
    }, 900);
  };

  useMainButton({
    text: 'Продолжить',
    onClick: runPrimary,
    visible: !sheetOpen,
    loading: primaryLoading,
  });

  const handleDelete = async () => {
    const confirmed = await confirmAction('Удалить демо-блок? Это действие нельзя отменить.');
    if (confirmed) {
      haptic.success();
      toast({ title: 'Удалено', description: 'Так работает нативное подтверждение', tone: 'success' });
    } else {
      haptic.warning();
    }
  };

  const confirmMethod = () => {
    const selected = PAYOUT_METHODS.find((item) => item.id === method);
    haptic.success();
    setSheetOpen(false);
    toast({
      title: 'Способ выбран',
      description: selected?.title ?? 'Готово',
      tone: 'success',
    });
  };

  const promoError = promo.length > 0 && promo !== 'RESHAPS' ? 'Промокод не найден' : undefined;

  return (
    <>
      <Screen
        title="reshaps"
        subtitle="Дизайн-система · Telegram Mini App"
        headerRight={
          <>
            {previewAvailable ? (
              <button
                type="button"
                className={styles.iconButton}
                aria-label={theme === 'light' ? 'Включить тёмную тему' : 'Включить светлую тему'}
                onClick={() => {
                  haptic.tap();
                  setTheme(theme === 'light' ? 'dark' : 'light');
                }}
              >
                {theme === 'light' ? (
                  <Moon size={20} strokeWidth={2} aria-hidden="true" />
                ) : (
                  <Sun size={20} strokeWidth={2} aria-hidden="true" />
                )}
              </button>
            ) : null}
            <button
              type="button"
              className={styles.avatarButton}
              aria-label="Открыть профиль"
              onClick={() => {
                haptic.tap();
                openSoon('Профиль');
              }}
            >
              <Avatar src={user?.photo_url} name={userName} />
            </button>
          </>
        }
      >
        {previewAvailable ? (
          <p className={styles.previewHint}>
            Браузерное превью: тема переключается кнопкой в шапке. В Telegram цвета
            приходят из `themeParams`.
          </p>
        ) : null}

        <BalanceHero
          label="Доход за неделю"
          amount="6 240"
          currency="₽"
          tag="Рефералка"
          hint="Выплата в пятницу · бонусы уже в сумме"
        />

        <QuickActions
          items={[
            {
              id: 'topup',
              label: 'Пополнить',
              icon: Plus,
              color: 'blue',
              onClick: () => openSoon('Пополнение'),
            },
            {
              id: 'withdraw',
              label: 'Вывести',
              icon: ArrowUpRight,
              color: 'green',
              onClick: () => openSoon('Вывод'),
            },
            {
              id: 'history',
              label: 'История',
              icon: Clock,
              color: 'purple',
              onClick: () => openSoon('История'),
            },
          ]}
        />

        <section className={styles.promoBlock}>
          <div className={styles.rowHead}>
            <h2 className={styles.rowTitle}>Акции</h2>
            <button type="button" className={styles.rowLink} onClick={() => openSoon('Все акции')}>
              Все
            </button>
          </div>
          <PromoRow
            items={[
              {
                id: 'welcome',
                title: 'Бонус новичка',
                icon: Gift,
                gradient: 'blue',
                onClick: () => openSoon('Бонус новичка'),
              },
              {
                id: 'friend',
                title: 'Пригласи друга',
                icon: Sparkles,
                gradient: 'purple',
                onClick: () => openSoon('Рефералка'),
              },
              {
                id: 'cashback',
                title: 'Кэшбэк 5%',
                icon: Percent,
                gradient: 'pink',
                onClick: () => openSoon('Кэшбэк'),
              },
              {
                id: 'fast',
                title: 'Вывод за минуту',
                icon: Zap,
                gradient: 'green',
                onClick: () => openSoon('Быстрый вывод'),
              },
            ]}
          />
        </section>

        <Section title="Аккаунт">
          <Cell
            icon={User}
            iconColor="blue"
            title="Профиль"
            value={userHandle}
            onClick={() => openSoon('Профиль')}
          />
          <Cell
            icon={Gift}
            iconColor="purple"
            title="Рефералка"
            value="6 друзей"
            onClick={() => openSoon('Рефералка')}
          />
          <Cell
            icon={Bell}
            iconColor="orange"
            title="Уведомления"
            accessory={
              <Switch label="Уведомления" checked={notifications} onChange={setNotifications} />
            }
          />
          <Cell
            icon={Globe}
            iconColor="cyan"
            title="Язык"
            value="Русский"
            onClick={() => openSoon('Язык')}
          />
        </Section>

        <Section title="Помощь" footer="Ответим в чате — обычно за пару минут">
          <Cell
            icon={ShieldCheck}
            iconColor="green"
            title="Безопасность"
            value="Включена"
            onClick={() => openSoon('Безопасность')}
          />
          <Cell
            icon={HelpCircle}
            iconColor="slate"
            title="Поддержка"
            onClick={() => openSoon('Поддержка')}
          />
        </Section>

        <div className={styles.divider}>
          <span className={styles.dividerLabel}>Компоненты</span>
          <span className={styles.dividerLine} />
        </div>

        <Section title="Кнопки">
          <div className={styles.stack}>
            <Button onClick={runPrimary} loading={primaryLoading}>
              Продолжить
            </Button>
            <Button variant="secondary" onClick={() => openSoon('Подробнее')}>
              Подробнее
            </Button>
            <Button variant="ghost" onClick={() => openSoon('Пропустить')}>
              Пропустить
            </Button>
            <Button variant="danger" onClick={handleDelete}>
              Удалить
            </Button>
            <Button variant="secondary" disabled>
              Недоступно
            </Button>
          </div>
        </Section>

        <div className={styles.group}>
          <h2 className={styles.groupTitle}>Поля</h2>
          <div className={styles.inputs}>
            <Input
              label="Сумма вывода"
              placeholder="Минимум 500 ₽"
              inputMode="decimal"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              hint="Без комиссии"
            />
            <Input
              label="Промокод"
              placeholder="Введите код"
              value={promo}
              onChange={(event) => setPromo(event.target.value)}
              hint="Попробуйте RESHAPS"
              error={promoError}
            />
          </div>
        </div>

        <Section title="Выбор">
          <div className={styles.choice}>
            <Checkbox checked={marketing} onChange={setMarketing}>
              Присылать новости и акции
            </Checkbox>
            <div className={styles.choiceDivider} />
            <p className={styles.miniLabel}>Способ вывода</p>
            <RadioGroup
              options={PAYOUT_OPTIONS}
              value={payout}
              onChange={setPayout}
              label="Способ вывода"
            />
          </div>
        </Section>

        <Section title="Чипы и бейджи">
          <div className={styles.stack}>
            <Chips
              items={FILTERS}
              value={filter}
              onChange={setFilter}
              ariaLabel="Фильтр операций"
            />
            <div className={styles.badges}>
              <Badge count={6} />
              <Badge count={128} tone="danger" />
              <Badge dot tone="accent" />
              <Badge dot tone="neutral" />
              <span className={styles.badgeHint}>счётчики</span>
            </div>
          </div>
        </Section>

        <Section title="Пустое состояние">
          <EmptyState
            icon={Inbox}
            iconColor="slate"
            title="Пока пусто"
            text="Здесь появятся операции, как только вы пополните баланс"
            action={
              <Button variant="secondary" block={false} onClick={() => openSoon('Пополнение')}>
                Пополнить
              </Button>
            }
          />
        </Section>

        <Section title="Загрузка">
          <div className={styles.skeletonList}>
            {SKELETON_ROWS.map((row) => (
              <div key={row} className={styles.skeletonRow}>
                <Skeleton width={36} height={36} radius={10} />
                <div className={styles.skeletonLines}>
                  <Skeleton width="62%" height={12} />
                  <Skeleton width="38%" height={10} />
                </div>
              </div>
            ))}
          </div>
        </Section>

        <Section title="Шторка и тост">
          <div className={styles.stack}>
            <Button
              variant="secondary"
              onClick={() => {
                haptic.tap();
                setSheetOpen(true);
              }}
            >
              Открыть шторку
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                haptic.tap();
                toast({ title: 'Тост', description: 'Исчезнет через 2,4 секунды' });
              }}
            >
              Показать тост
            </Button>
          </div>
        </Section>

        <footer className={styles.footer}>
          <p>MainButton, BackButton и HapticFeedback подключены через Telegram SDK</p>
          <p className={styles.footerMuted}>360–430 px · без теней · только системный шрифт</p>
        </footer>
      </Screen>

      <BottomSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="Способ вывода"
        description="Демо шторки: закройте свайпом или тапом по фону"
        footer={<Button onClick={confirmMethod}>Продолжить</Button>}
      >
        <div className={styles.methods}>
          {PAYOUT_METHODS.map((item) => {
            const Icon = item.icon;
            return (
              <Cell
                key={item.id}
                icon={Icon}
                iconColor={item.color}
                title={item.title}
                value={item.note}
                chevron={false}
                onClick={() => setMethod(item.id)}
                accessory={
                  method === item.id ? (
                    <Check
                      size={20}
                      strokeWidth={2.6}
                      className={styles.methodCheck}
                      aria-hidden="true"
                    />
                  ) : undefined
                }
              />
            );
          })}
        </div>
        <p className={styles.sheetHint}>Комиссия 0 ₽ · зачисление за 5 минут</p>
      </BottomSheet>
    </>
  );
}
