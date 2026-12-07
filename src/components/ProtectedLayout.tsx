import { InvitationDialog } from './AccountShareControls'
import {NativeTasksProvider} from '../lib/nativeTasks'
import { Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useSharingSync } from '../lib/accountSharing'
import { useAuth } from '../lib/AuthContext'
import { useLiveTimerNotification } from '../lib/push'
import { reportAppSeen } from '../lib/queries/feedback'
import { useTask } from '../lib/queries/tasks'
import { useActiveTimer } from '../lib/queries/timer'
import { useTheme } from '../lib/theme'
import { useUserSettings } from '../lib/queries/userSettings'
import { pickInitialWorkspace, useWorkspaces } from '../lib/workspace'
import { ActiveTimerBar } from './ActiveTimerBar'
import { BottomTabBar } from './BottomTabBar'
import { AppCommands } from './CommandPalette'
import { DesktopSidebar } from './DesktopSidebar'
import { NetworkBanner } from './NetworkBanner'
import { NewTaskSheet } from './NewTaskSheet'
import { ReleaseBanner } from './ReleaseBanner'
import { StaleTimerBanner } from './StaleTimerBanner'
import { FocusBreakBar, FocusWatcher } from './FocusWatcher'
import { TipHost } from './Tip'
import { useNavDirection } from '../lib/navMotion'
import { documentTitle } from '../lib/docTitle'
import { elapsedSeconds, useTicker } from '../lib/time'
import { useScreenMotion } from '../lib/screenMotion'
import { CompactTitle } from './CompactTitle'
import { PullToRefresh } from './PullToRefresh'

/** Фоновые связки приложения: плашка учёта в уведомлениях и переходы по нажатию на них. */
function useAppEffects() {
  const navigate = useNavigate()
  const { data: activeTimer } = useActiveTimer()
  const { data: task } = useTask(activeTimer?.task_id)
  useLiveTimerNotification(activeTimer, task?.name.trim())

  // заголовок вкладки: экран или открытая задача, при учёте — время впереди (0.60)
  const { pathname } = useLocation()
  const sharing = useSharingSync()
  const openId = pathname.match(/^\/tasks\/([^/]+)$/)?.[1]
  const { data: openTask } = useTask(openId && openId !== 'new' ? openId : undefined)
  useTicker(!!activeTimer)
  const title = documentTitle(pathname, openTask?.name ?? sharing?.tasks.find(t=>t.id===openId)?.name, activeTimer ? elapsedSeconds(activeTimer.started_at) : null)
  useEffect(() => {
    document.title = title
  }, [title])

  // «был в приложении» и версия — для активности и версий в админке; раз за запуск
  useEffect(() => reportAppSeen(), [])

  // нажали на уведомление при открытом приложении — воркер просит перейти к задаче
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type === 'semternity:navigate' && typeof e.data.url === 'string') navigate(e.data.url)
    }
    navigator.serviceWorker.addEventListener('message', onMessage)
    return () => navigator.serviceWorker.removeEventListener('message', onMessage)
  }, [navigate])
}

function SignedIn() {
  const [sheetOpen, setSheetOpen] = useState(false)
  const openCreate = useCallback(() => setSheetOpen(true), [])
  useAppEffects()
  const { pathname } = useLocation()
  // «Задачи» — рабочее место во всю высоту экрана, поля держат сами панели
  const fullBleed = pathname === '/tasks' || pathname.startsWith('/tasks/')
  // анимация перехода (0.57): «Задачи» целиком — один экран, список ↔ карточку анимирует сама вкладка
  const screenKey = fullBleed ? '/tasks' : pathname
  const dir = useNavDirection(screenKey)
  // на телефоне двигаются оба экрана, включая список → карточку внутри «Задач» (0.59)
  const contentRef = useRef<HTMLDivElement>(null)
  useScreenMotion(contentRef, pathname, useNavDirection(pathname))

  return (
    <div className="min-h-full lg:flex">
      <DesktopSidebar onCreate={() => setSheetOpen(true)} />

      <div className="min-w-0 flex-1">
        {/* статус трекинга — наверху и всегда на виду при прокрутке, а не внизу у таб-бара */}
        <div className="app-top sticky top-0 z-40">
          <NetworkBanner />
          <StaleTimerBanner />
          <FocusBreakBar />
        </div>
        <div ref={contentRef} className={`app-content lg:pb-0 ${fullBleed ? 'app-content-full' : ''}`}>
          {/* редкие экраны грузятся по первому заходу — шапка и панель при этом на месте */}
          <div key={screenKey} className="route-enter" data-dir={dir}>
            <Suspense fallback={null}>
              <Outlet />
            </Suspense>
          </div>
        </div>
      </div>

      {/* крупный заголовок ушёл вверх — название в матовой шапке (0.60) */}
      <CompactTitle pathname={pathname} />
      {/* потянуть вниз на корневом экране — обновить (0.60) */}
      <PullToRefresh contentRef={contentRef} />
      {/* на телефоне учёт — плашкой над таб-баром на любом экране (0.57) */}
      <ActiveTimerBar placement="bottom" />
      <BottomTabBar onCreate={() => setSheetOpen(true)} />
      <InvitationDialog />
      <ReleaseBanner />
      <FocusWatcher />
      {/* подсказки рядом с функциями (0.43) */}
      <TipHost />
      <NewTaskSheet open={sheetOpen} onClose={() => setSheetOpen(false)} />
      {/* ⌘K и горячие клавиши — для клавиатуры; на телефоне просто не срабатывают */}
      <AppCommands onCreate={openCreate} />
    </div>
  )
}

export function ProtectedLayout() {
  const { session, loading } = useAuth()
  // тема «как в системе» следит за переключением системы, пока открыто приложение
  useTheme()

  if (loading) return null
  if (!session) return <Navigate to="/login" replace />
  return <OnboardingGate />
}

/**
 * Первый экран — выбор пресета — до основного приложения. Строгое сравнение с null: у
 * старых версий базы колонки нет (undefined), и тогда никого никуда не уводим.
 */
function OnboardingGate() {
  const location=useLocation()
  const { data: settings, isLoading, isError } = useUserSettings()
  if (isLoading) return null
  if (!isError && (settings === null || settings?.onboarded_at === null)) return <Navigate to="/welcome" state={{returnTo:location.pathname+location.search}} replace />
  return <WorkspaceGate />
}

/**
 * Пространство выбирается до первого запроса задач: запросы берут его в момент выборки.
 * Запомненное на устройстве — если ещё есть, иначе основное. Пространств нет совсем (до
 * миграции) — работаем как раньше, без фильтра не останемся: запросы просто вернут пусто.
 */
function WorkspaceGate() {
  const { data: workspaces, isLoading, isError } = useWorkspaces()
  if (isLoading) return null
  if (!isError && workspaces) pickInitialWorkspace(workspaces)
  return <NativeTasksProvider><SignedIn /></NativeTasksProvider>
}
