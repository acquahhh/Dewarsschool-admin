import { createFileRoute } from "@tanstack/react-router";
import { supabaseUrl } from "@/integrations/supabase/client.server";

/**
 * Short link sent to parents on WhatsApp: /r/<token> opens that student's report card PDF.
 * If the PDF hasn't been stored, it falls back to the report card page.
 */
export const Route = createFileRoute("/r/$token")({
  server: {
    handlers: {
      GET: async ({ params, request }) => {
        const token = params.token.replace(/\.pdf$/i, "");
        if (!/^[0-9a-f-]{36}$/i.test(token)) return new Response("Not found", { status: 404 });
        const pdf = `${supabaseUrl()}/storage/v1/object/public/report-cards/${token}.pdf`;
        const head = await fetch(pdf, { method: "HEAD" }).catch(() => null);
        const target = head?.ok ? pdf : new URL(`/report/${token}`, request.url).toString();
        return new Response(null, { status: 302, headers: { Location: target, "Cache-Control": "no-store" } });
      },
    },
  },
});
