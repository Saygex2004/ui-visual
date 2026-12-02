import { Suspense, lazy } from 'react';
// TanStack Router — typed routes (FRONTEND.md §2). Phase 3 adds the auth
// guard: `/login` is the only public route; everything else lives under a
// pathless `protectedRoute` layout whose `beforeLoad` ensures a session
// (redirecting to `/login?redirect=<here>` otherwise) and whose component
// (ProtectedLayout) renders the forced-password-change screen or the app
// shell. `/admin` additionally requires the admin role.
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Outlet,
  redirect,
  useSearch,
} from '@tanstack/react-router';
import type { QueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { AREA_SLUGS, hasVista, type AreaSlug, type MeResponse, type Vista } from '@pvp/shared';
import { LoginScreen } from '../features/auth/LoginScreen.js';
import { AccountsScreen } from '../features/admin/AccountsScreen.js';
import { CategoriesScreen } from '../features/admin/CategoriesScreen.js';
import { SlackSettimanaleScreen } from '../features/admin/SlackSettimanaleScreen.js';
import { CartaTemplatesScreen } from '../features/admin/CartaTemplatesScreen.js';
import { CartaFirmatariScreen } from '../features/admin/CartaFirmatariScreen.js';
import { CartaAziendeScreen } from '../features/admin/CartaAziendeScreen.js';
import { PraticheScreen } from '../features/pratiche/PraticheScreen.js';
import { praticheSearchSchema } from '../features/pratiche/praticheUrlState.js';
import { ProcedureScreen } from '../features/procedure/ProcedureScreen.js';
import { procedureSearchSchema } from '../features/procedure/urlState.js';
import { SisterScreen } from '../features/sister/SisterScreen.js';
import { sisterSearchSchema } from '../features/sister/urlState.js';
// Loaded on demand, not with the app: the letterhead view pulls in the Word
// generation library, and that is dead weight in the first download for
// everyone who does not hold the `carta` view — which, by design, is most
// people. It arrives when the route is opened.
const CartaScreen = lazy(() =>
  import('../features/carta/CartaScreen.js').then((m) => ({ default: m.CartaScreen })),
);

function CartaLazy() {
  return (
    <Suspense fallback={null}>
      <CartaScreen />
    </Suspense>
  );
}
import { AdminActivityScreen } from '../features/admin/AdminActivityScreen.js';
import { ChangelogPage } from '../features/bacheca/ChangelogPage.js';
import { CalendarAssignmentScreen } from '../features/admin/CalendarAssignmentScreen.js';
import { LandingScreen } from '../features/dashboard/LandingScreen.js';
import { AreaView } from '../features/dashboard/AreaView.js';
import { WorkspacePanel } from '../features/workspace/WorkspacePanel.js';
import { MyChatsScreen } from '../features/chat/MyChatsScreen.js';
import { ChatThreadRoute } from '../features/chat/ChatThreadRoute.js';
import { MonthView } from '../features/calendar/MonthView.js';
import { DayView } from '../features/calendar/DayView.js';
import { areaSearchSchema, listingSearchSchema } from '../features/dashboard/urlState.js';
import { calendarSearchSchema } from '../features/calendar/urlState.js';
import { adminCalendarSearchSchema } from '../features/admin/adminCalendarUrlState.js';
import { ProtectedLayout } from './ProtectedLayout.js';
import { meQueryKey } from '../features/auth/hooks.js';
import { fetchMe } from '../features/auth/api.js';
import { ApiError } from '../lib/apiClient.js';

export interface RouterContext {
  queryClient: QueryClient;
}

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: () => <Outlet />,
});

const loginSearchSchema = z.object({ redirect: z.string().optional() });

function LoginRouteComponent() {
  const { redirect: redirectTo } = useSearch({ strict: false }) as { redirect?: string };
  return <LoginScreen redirectTo={redirectTo} />;
}

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  validateSearch: loginSearchSchema,
  beforeLoad: async ({ context, search }) => {
    let me = context.queryClient.getQueryData<MeResponse>(meQueryKey);
    if (me === undefined) {
      try {
        me = await context.queryClient.fetchQuery({ queryKey: meQueryKey, queryFn: fetchMe });
      } catch {
        me = undefined; // not authenticated — show the login form
      }
    }
    if (me) {
      const target = search.redirect?.startsWith('/') ? search.redirect : '/';
      throw redirect({ to: target });
    }
  },
  component: LoginRouteComponent,
});

const protectedRoute = createRoute({
  id: 'protected-layout',
  getParentRoute: () => rootRoute,
  beforeLoad: async ({ context, location }) => {
    try {
      await context.queryClient.ensureQueryData({ queryKey: meQueryKey, queryFn: fetchMe });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        throw redirect({ to: '/login', search: { redirect: location.href } });
      }
      throw err;
    }
  },
  component: ProtectedLayout,
});

const indexRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/',
  component: LandingScreen,
});

const areaRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/aste/$area',
  validateSearch: areaSearchSchema,
  beforeLoad: ({ params, context }) => {
    // Not a search param (FRONTEND.md §2's "fall back silently" rule) — an
    // unrecognized area segment isn't a valid page at all, so it redirects
    // rather than degrading in place.
    if (!AREA_SLUGS.includes(params.area as AreaSlug)) {
      throw redirect({ to: '/' });
    }
    // An area slug is also a vista code, by construction (constants/areas.ts).
    requireVista(params.area as Vista)({ context });
  },
  component: AreaView,
});

const listingRoute = createRoute({
  getParentRoute: () => areaRoute,
  path: '/lotto/$id',
  validateSearch: listingSearchSchema,
  component: WorkspacePanel,
});

// The parent's beforeLoad already populated the cache — this is a
// synchronous read. Server-side role enforcement is the real control
// (SPECIFICATIONS.md §7); this only avoids rendering the screen client-side.
// Shared by every /admin/* route so the check lives in exactly one place.
function requireAdmin({ context }: { context: RouterContext }) {
  const me = context.queryClient.getQueryData<MeResponse>(meQueryKey);
  if (me?.user.role !== 'admin') {
    throw redirect({ to: '/' });
  }
}

const adminRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/admin',
  beforeLoad: requireAdmin,
  component: AccountsScreen,
});

// Pratiche: admin-only like the /admin/* routes, but deliberately at the top
// level — it is a view chosen from the landing screen, not an administration
// screen, and nesting it under /admin would say the opposite.
/** Redirects home when the account may not open this view. Presentation
 *  only — the API refuses independently; this exists so a typed URL lands
 *  somewhere sensible instead of on an empty screen full of errors. */
function requireVista(vista: Vista) {
  return ({ context }: { context: RouterContext }) => {
    const me = context.queryClient.getQueryData<MeResponse>(meQueryKey);
    if (me && !hasVista(me.user, vista, me.viste_stati)) throw redirect({ to: '/' });
  };
}

const praticheRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/pratiche',
  validateSearch: praticheSearchSchema,
  beforeLoad: requireVista('pratiche'),
  component: PraticheScreen,
});

// Procedure concorsuali: the scheda is a search param, not a child route, so
// it opens over the table without remounting it (filters and scroll stay).
const procedureRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/procedure',
  validateSearch: procedureSearchSchema,
  beforeLoad: requireVista('procedure'),
  component: ProcedureScreen,
});

// Ricerche Sister: same shape as the procedure view — the scheda is a search
// param over the table.
const sisterRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/sister',
  validateSearch: sisterSearchSchema,
  beforeLoad: requireVista('sister'),
  component: SisterScreen,
});

const cartaRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/carta',
  beforeLoad: requireVista('carta'),
  component: CartaLazy,
});

const adminCategoriesRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/admin/categorie',
  beforeLoad: requireAdmin,
  component: CategoriesScreen,
});

const adminCartaRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/admin/testi-carta',
  beforeLoad: requireAdmin,
  component: CartaTemplatesScreen,
});

const adminFirmatariRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/admin/firmatari',
  beforeLoad: requireAdmin,
  component: CartaFirmatariScreen,
});

const adminAziendeRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/admin/aziende',
  beforeLoad: requireAdmin,
  component: CartaAziendeScreen,
});

const adminSlackRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/admin/slack',
  beforeLoad: requireAdmin,
  component: SlackSettimanaleScreen,
});

const adminActivityRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/admin/attivita',
  beforeLoad: requireAdmin,
  component: AdminActivityScreen,
});

const adminCalendarRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/admin/calendario',
  validateSearch: adminCalendarSearchSchema,
  beforeLoad: requireAdmin,
  component: CalendarAssignmentScreen,
});

const calendarRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/calendario',
  validateSearch: calendarSearchSchema,
  component: MonthView,
});

const calendarDayRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/calendario/$date',
  component: DayView,
});

// Open to every signed-in account, whatever its views: it is about the
// application as a whole. Writing is admin-only, enforced by the API.
const changelogRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/changelog',
  component: ChangelogPage,
});

const chatListRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/chat',
  component: MyChatsScreen,
});

const chatThreadRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/chat/$listingId',
  component: ChatThreadRoute,
});

const routeTree = rootRoute.addChildren([
  loginRoute,
  protectedRoute.addChildren([
    indexRoute,
    areaRoute.addChildren([listingRoute]),
    adminRoute,
    praticheRoute,
    procedureRoute,
    sisterRoute,
    cartaRoute,
    adminCategoriesRoute,
    adminCartaRoute,
    adminFirmatariRoute,
    adminAziendeRoute,
    adminActivityRoute,
    adminSlackRoute,
    adminCalendarRoute,
    calendarRoute,
    calendarDayRoute,
    chatListRoute,
    chatThreadRoute,
    changelogRoute,
  ]),
]);

export function createAppRouter(queryClient: QueryClient) {
  return createRouter({ routeTree, context: { queryClient } });
}

export type AppRouter = ReturnType<typeof createAppRouter>;

declare module '@tanstack/react-router' {
  interface Register {
    router: AppRouter;
  }
}
