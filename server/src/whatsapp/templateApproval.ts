import { AppError } from "../middleware/errorHandler";
import { getWhatsAppConfig } from "./config";

import hindi from "./remindersHi.json";
import plans from "./portalTemplates.json";
export const LOGIN_TEMPLATE = "kmj_portal_login";
interface Component {
  code_expiration_minutes?: number;
  type: string;
  format?: string;
  text?: string;
  buttons?: Array<{ url?: string; type: string; text?: string }>;
}
interface Template {
  name: string;
  language: string;
  status: string;
  category: string;
  components: Component[];
}

// Verify on owner actions only. The message worker never makes a catalog request per customer.
export async function verifyTemplateApproval(
  name: string,
  language: string,
  category: string,
  header: string,
  bodyParamCount: number
) {
  const cfg = getWhatsAppConfig();
  if (cfg.provider !== "meta") return;
  if (!cfg.accessToken || !cfg.wabaId)
    throw new AppError(400, "Connect the Meta business account before verifying templates.");
  const url = new URL(
    `https://graph.facebook.com/${cfg.graphApiVersion}/${cfg.wabaId}/message_templates`
  );
  url.search = new URLSearchParams({
    name,
    fields: "name,status,language,category,components",
    limit: "100",
  }).toString();
  let templates: Template[];
  try {
    const result = await fetch(url, {
      headers: { Authorization: "Bearer " + cfg.accessToken },
      signal: AbortSignal.timeout(10000),
      redirect: "error",
    });
    if (!result.ok) throw new Error();
    const json = (await result.json()) as { data?: Template[] };
    if (!Array.isArray(json.data)) throw new Error();
    templates = json.data;
  } catch {
    throw new AppError(
      502,
      "Could not verify templates with Meta. Check the connection and template access, then retry."
    );
  }
  const template = templates.find((t) => t.name === name && t.language === language);
  if (!template)
    throw new AppError(400, "Meta could not find this template. Check its name and language code.");
  if (template.status !== "APPROVED")
    throw new AppError(400, "Meta has not approved this template yet.");
  if (template.category !== category.toUpperCase())
    throw new AppError(400, "Choose a Meta template in the same category as this event.");
  const body = template.components?.find((c) => c.type === "BODY")?.text;
  const slots = body?.match(/\{\{[^}]+\}\}/g) || [];
  if (
    !body ||
    slots.length !== bodyParamCount ||
    slots.some((key, i) => key !== "{{" + (i + 1) + "}}")
  ) {
    throw new AppError(
      400,
      "Match the body parameters to the numbered placeholders in WhatsApp Manager."
    );
  }
  const buttons = template.components.find((c) => c.type === "BUTTONS")?.buttons;
  const footer = template.components.find((c) => c.type === "FOOTER");
  if (category === "authentication") {
    if (
      name !== LOGIN_TEMPLATE ||
      footer?.code_expiration_minutes !== 5 ||
      buttons?.length !== 1 ||
      buttons[0].type !== "URL" ||
      !buttons[0].url?.startsWith("https://www.whatsapp.com/otp/code/?otp_type=COPY_CODE&") ||
      !buttons[0].url.includes("{{1}}")
    )
      throw new AppError(400, "Use the five-minute KMJ Copy code authentication template.");
    return;
  }
  const head = template.components.find((c) => c.type === "HEADER");
  const plan = Object.values(language === "hi" ? hindi : language === "en" ? plans : {}).find(
    (p) => p.name === name
  );
  if (
    plan &&
    (buttons?.length !== 1 ||
      buttons[0].type !== "URL" ||
      buttons[0].url !== plan.url ||
      buttons[0].text !== plan.button ||
      body !== plan.body ||
      footer?.text !== plan.footer ||
      (plan.header !== "DOCUMENT" && head?.text !== plan.header))
  )
    throw new AppError(
      400,
      "The approved text or portal button differs from the KMJ template. Review it in WhatsApp Manager."
    );
  const staticHeader = !head || (head.format === "TEXT" && !head.text?.includes("{{"));
  if (header === "document" ? head?.format !== "DOCUMENT" : !staticHeader)
    throw new AppError(
      400,
      "The Meta header does not match this event. Use a document for invoices or a fixed text header for other messages."
    );
  if (
    template.components.some(
      (c) =>
        c.buttons?.some((b) => b.url?.includes("{{") || b.type === "COPY_CODE") ||
        c.type === "CAROUSEL"
    )
  )
    throw new AppError(400, "Choose a template without dynamic buttons or a carousel.");
}
