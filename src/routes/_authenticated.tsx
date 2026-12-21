import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/_authenticated")({
  // The Supabase session lives in the browser (localStorage), so signed-in pages must
  // run their auth check on the client. On the server there is no session, which used
  // to bounce every refresh or bookmarked link back through /auth to the dashboard.
  ssr: false,
  beforeLoad: async ({ location }) => {
    const { data } = await supabase.auth.getSession();
    if (!data.session) {
      throw redirect({ to: "/auth", search: { redirect: location.href } as never });
    }
  },
  component: () => <Outlet />,
});
