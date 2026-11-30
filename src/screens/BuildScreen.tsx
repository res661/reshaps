import { useState } from 'react';
import { Check, Lightbulb, Plus, Rocket, WifiOff } from 'lucide-react';
import type { ItemType, SharedItem, SharedMember } from '../../shared/types';
import {
  Avatar,
  BottomSheet,
  Button,
  Card,
  Cell,
  Chips,
  EmptyState,
  IconTile,
  Input,
  Screen,
  Skeleton,
  useToast,
  type ChipItem,
  type TileColor,
} from '../components';
import { useBuildSession } from '../hooks/useBuildSession';
import { useMainButton } from '../hooks/useMainButton';
import { cx } from '../lib/cx';
import { haptic } from '../lib/telegram';
import styles from './BuildScreen.module.css';

const TYPE_ITEMS: ChipItem[] = [
  { id: 'task', label: 'Задача' },
  { id: 'idea', label: 'Идея' },
];

const MEMBER_COLORS: TileColor[] = ['blue', 'green', 'orange', 'pink', 'cyan', 'purple'];

function plural(count: number, one: string, few: string, many: string): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return few;
  return many;
}

function Participants({ members }: { members: SharedMember[] }) {
  const visible = members.slice(0, 3);
  const rest = members.length - visible.length;
  const online = members.filter((member) => member.online).length;

  return (
    <div className={styles.people}>
      <div className={styles.avatars}>
        {visible.map((member, index) => (
          <Avatar
            key={member.id}
            name={member.name}
            src={member.photoUrl}
            size={28}
            color={MEMBER_COLORS[index % MEMBER_COLORS.length]}
            className={styles.avatar}
          />
        ))}
        {rest > 0 ? <span className={styles.avatarMore}>+{rest}</span> : null}
      </div>
      <span className={styles.peopleText}>
        {members.length} {plural(members.length, 'участник', 'участника', 'участников')}
      </span>
      {online > 0 ? (
        <span className={styles.online}>
          <span className={styles.onlineDot} aria-hidden="true" />
          {online} онлайн
        </span>
      ) : null}
    </div>
  );
}

function TaskRow({
  item,
  onToggle,
}: {
  item: SharedItem;
  onToggle: (id: string) => void;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={item.done}
      className={styles.task}
      onClick={() => onToggle(item.id)}
    >
      <span className={styles.check} data-done={item.done || undefined}>
        {item.done ? <Check size={14} strokeWidth={3} aria-hidden="true" /> : null}
      </span>
      <span className={styles.taskText} data-done={item.done || undefined}>
        {item.text}
      </span>
    </button>
  );
}

function BuildLoading() {
  return (
    <Screen title="BUILD" subtitle="Live object">
      <Card className={styles.objectCard}>
        <Skeleton width={92} height={22} radius={999} />
        <div className={styles.loadingTitle}>
          <Skeleton width="72%" height={26} radius={8} />
        </div>
        <div className={styles.loadingPeople}>
          <Skeleton width={28} height={28} radius={14} />
          <Skeleton width={28} height={28} radius={14} />
          <Skeleton width={96} height={12} radius={6} />
        </div>
      </Card>
      <Card padded={false} className={styles.listCard}>
        {['one', 'two', 'three', 'four'].map((key) => (
          <div key={key} className={styles.skeletonTask}>
            <Skeleton width={22} height={22} radius={11} />
            <Skeleton width="64%" height={14} radius={7} />
          </div>
        ))}
      </Card>
    </Screen>
  );
}

function BuildLanding({ botUsername }: { botUsername: string | null }) {
  const enterDemo = (user: 1 | 2): void => {
    const url = new URL(window.location.href);
    url.search = `?demo=1&user=${user}`;
    window.location.assign(url);
  };

  return (
    <Screen title="BUILD" subtitle="Live object">
      <Card className={styles.landingCard}>
        <IconTile icon={Rocket} color="blue" size="lg" />
        <h2 className={styles.landingTitle}>Объект живёт в Telegram</h2>
        <p className={styles.landingText}>
          Откройте BUILD из группового чата — у всех участников будет один и тот же
          список. Изменения появляются сразу, без пересылки сообщений.
        </p>
        {botUsername ? <p className={styles.botName}>Бот: @{botUsername}</p> : null}
      </Card>

      <Button variant="secondary" onClick={() => enterDemo(1)}>
        Открыть демо
      </Button>
      <Button variant="ghost" onClick={() => enterDemo(2)}>
        Войти как второй участник
      </Button>
      {botUsername ? (
        <Button
          variant="ghost"
          onClick={() => {
            window.open(`https://t.me/${botUsername}?startapp=build`, '_blank', 'noopener');
          }}
        >
          Открыть в Telegram
        </Button>
      ) : null}

      <p className={styles.landingHint}>
        Демо работает в двух вкладках: первая — участник 1, вторая — участник 2.
        Изменения синхронизируются.
      </p>
    </Screen>
  );
}

function BuildError({ message, onRetry }: { message: string | null; onRetry: () => void }) {
  return (
    <Screen title="BUILD" subtitle="Live object">
      <Card padded={false} className={styles.errorCard}>
        <EmptyState
          icon={WifiOff}
          iconColor="red"
          title="Не удалось открыть объект"
          text={message ?? 'Проверьте соединение и попробуйте снова'}
          action={
            <Button variant="secondary" block={false} onClick={onRetry}>
              Повторить
            </Button>
          }
        />
      </Card>
    </Screen>
  );
}

export function BuildScreen() {
  const session = useBuildSession();
  const toast = useToast();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [type, setType] = useState<ItemType>('task');
  const [text, setText] = useState('');
  const [adding, setAdding] = useState(false);

  const { status, state, error, connected, demo, botUsername, addItem, toggleItem, retry } =
    session;

  const openSheet = (): void => {
    if (status !== 'ready' || !state) return;
    haptic.tap();
    setSheetOpen(true);
  };

  useMainButton({
    text: 'Добавить пункт',
    onClick: openSheet,
    visible: status === 'ready' && Boolean(state) && !sheetOpen,
    enabled: status === 'ready' && Boolean(state),
  });

  const closeSheet = (): void => {
    setSheetOpen(false);
    setText('');
    setType('task');
  };

  const submit = async (): Promise<void> => {
    const value = text.trim();
    if (!value || adding || !connected) return;

    setAdding(true);
    const ok = await addItem(type, value);
    setAdding(false);
    if (!ok) return;

    closeSheet();
    haptic.success();
    toast({
      title: type === 'task' ? 'Задача добавлена' : 'Идея добавлена',
      description: 'Уже у всех участников',
      tone: 'success',
    });
  };

  if (status === 'loading') {
    return <BuildLoading />;
  }

  if (status === 'landing') {
    return <BuildLanding botUsername={botUsername} />;
  }

  if (status === 'error' || !state) {
    return <BuildError message={error} onRetry={retry} />;
  }

  const tasks = state.items.filter((item) => item.type === 'task');
  const ideas = state.items.filter((item) => item.type === 'idea');
  const done = tasks.filter((item) => item.done).length;
  const subtitle = demo ? 'Live object · демо' : 'Live object';

  return (
    <>
      <Screen
        title="BUILD"
        subtitle={subtitle}
        headerRight={
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Добавить пункт"
            disabled={!connected}
            onClick={openSheet}
          >
            <Plus size={22} strokeWidth={2.2} aria-hidden="true" />
          </button>
        }
      >
        {!connected ? (
          <div className={styles.offline} role="status">
            <span className={styles.offlineDot} aria-hidden="true" />
            Соединение потеряно — переподключаемся
          </div>
        ) : null}

        <Card className={styles.objectCard}>
          <div className={styles.objectTop}>
            <span className={cx(styles.tag, !state.shared && styles.tagMuted)}>
              {state.shared ? 'Общий доступ' : 'Личный объект'}
            </span>
            <span className={styles.live} data-online={connected || undefined}>
              <span className={styles.liveDot} aria-hidden="true" />
              {connected ? 'live' : 'offline'}
            </span>
          </div>
          <h2 className={styles.objectTitle}>{state.title}</h2>
          <Participants members={state.members} />
        </Card>

        {!state.shared ? (
          <p className={styles.sharedHint}>
            Чтобы объект стал общим, откройте BUILD из группового чата Telegram.
          </p>
        ) : null}

        <section className={styles.block}>
          <div className={styles.blockHead}>
            <h2 className={styles.blockTitle}>План поездки</h2>
            <span className={styles.blockMeta}>
              {done} из {tasks.length} выполнено
            </span>
          </div>
          <Card padded={false} className={styles.listCard}>
            {tasks.length === 0 ? (
              <p className={styles.emptyRow}>Пока нет задач — добавьте первую</p>
            ) : (
              tasks.map((item) => (
                <TaskRow key={item.id} item={item} onToggle={toggleItem} />
              ))
            )}
          </Card>
        </section>

        <section className={styles.block}>
          <div className={styles.blockHead}>
            <h2 className={styles.blockTitle}>Идеи</h2>
            <span className={styles.blockMeta}>{ideas.length}</span>
          </div>
          <Card padded={false} className={styles.listCard}>
            {ideas.length === 0 ? (
              <p className={styles.emptyRow}>Пока нет идей — добавьте первую</p>
            ) : (
              ideas.map((idea) => (
                <Cell
                  key={idea.id}
                  icon={Lightbulb}
                  iconColor="orange"
                  title={idea.text}
                  subtitle={idea.authorName ? `Автор: ${idea.authorName}` : undefined}
                  chevron={false}
                />
              ))
            )}
          </Card>
        </section>

        <p className={styles.footerHint}>
          Изменения сразу видны всем — без пересылки списков
        </p>
      </Screen>

      <BottomSheet
        open={sheetOpen}
        onClose={closeSheet}
        title="Новый пункт"
        description="Появится у всех участников сразу"
        footer={
          <Button
            onClick={() => {
              void submit();
            }}
            loading={adding}
            disabled={!text.trim() || !connected}
          >
            Добавить
          </Button>
        }
      >
        <div className={styles.sheetBody}>
          <Chips
            items={TYPE_ITEMS}
            value={type}
            onChange={(value) => setType(value === 'idea' ? 'idea' : 'task')}
            ariaLabel="Тип пункта"
            raised
          />
          <Input
            label="Название"
            placeholder={type === 'task' ? 'Например, выбрать отель' : 'Например, музей науки'}
            value={text}
            onChange={(event) => setText(event.target.value)}
            maxLength={120}
            autoFocus
            raised
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void submit();
              }
            }}
          />
          <p className={styles.sheetHint}>
            {type === 'task'
              ? 'Задача появится в плане и её сможет отметить любой участник'
              : 'Идея появится в общем списке с вашим именем'}
          </p>
        </div>
      </BottomSheet>
    </>
  );
}
