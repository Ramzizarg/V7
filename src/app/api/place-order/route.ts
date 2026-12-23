import { NextRequest, NextResponse } from "next/server";
import { neonQuery, resolveDatabaseUrl } from "@/lib/neon-db";
import { isValidTunisiaPhone, normalizeTunisiaPhoneDigits, TUNISIA_PHONE_ERROR } from "@/lib/phoneValidation";
import {
  decrementSizeStock,
  parseSizeStocks,
  serializeSizeStocks,
  totalSizeStock,
  type SizeStock,
} from "@/lib/productSizeStock";
import { sendOrderEmails, type OrderEmailPayload } from "@/lib/sendOrderEmails";
import { sendMetaOrderPurchase } from "@/lib/metaOrderPurchase";
import { toCalirexDelegation, toCalirexGovernorate } from "@/lib/tunisiaGovernorates";

export const runtime = "nodejs";
export const maxDuration = 60;

type PlaceOrderItem = {
  productId: number;
  product_name: string;
  quantity: number;
  price: number;
  size?: string | null;
  color?: string | null;
  image_url?: string | null;
};

type PlaceOrderBody = {
  fullName?: string;
  email?: string;
  phone?: string;
  phone2?: string;
  address?: string;
  city?: string;
  governorate?: string;
  couponCode?: string | null;
  discountAmount?: number;
  total?: number;
  subtotal?: number;
  shipping?: number;
  items?: PlaceOrderItem[];
  /** Meta click / browser cookies for CAPI Purchase + AppendClickAttribution */
  fbc?: string;
  fbp?: string;
};

type ProductStockRow = {
  id: number;
  name: string;
  stock: number;
  sizes: unknown;
};

export async function POST(req: NextRequest) {
  try {
    if (!resolveDatabaseUrl()) {
      return NextResponse.json({ error: "DATABASE_URL manquant." }, { status: 503 });
    }

    const body = (await req.json()) as PlaceOrderBody;
    const fullName = body.fullName?.trim() ?? "";
    const emailRaw = body.email?.trim().toLowerCase() ?? "";
    if (emailRaw && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRaw)) {
      return NextResponse.json({ error: "Adresse email invalide." }, { status: 400 });
    }
    const email = emailRaw;
    const phone = normalizeTunisiaPhoneDigits(body.phone ?? "");
    const phone2Raw = normalizeTunisiaPhoneDigits(body.phone2 ?? "");
    const phone2 = phone2Raw.length > 0 ? phone2Raw : "";
    const address = body.address?.trim() ?? "";
    const cityRaw = body.city?.trim() ?? "";
    const governorateRaw = body.governorate?.trim() ?? "";
    const governorate = toCalirexGovernorate(governorateRaw) || "";
    const city = toCalirexDelegation(governorate, cityRaw) || "";
    const items = Array.isArray(body.items) ? body.items : [];

    if (!fullName || !phone || !address || !city || !governorate) {
      return NextResponse.json(
        {
          error: !governorate && governorateRaw
            ? `Gouvernorat invalide: "${governorateRaw}".`
            : !city && cityRaw
              ? `Délégation invalide: "${cityRaw}".`
              : "Champs requis manquants.",
        },
        { status: 400 }
      );
    }
    if (!isValidTunisiaPhone(phone)) {
      return NextResponse.json({ error: TUNISIA_PHONE_ERROR }, { status: 400 });
    }
    if (phone2 && !isValidTunisiaPhone(phone2)) {
      return NextResponse.json({ error: "Le 2ᵉ téléphone doit contenir exactement 8 chiffres." }, { status: 400 });
    }
    if (items.length === 0) {
      return NextResponse.json({ error: "Panier vide." }, { status: 400 });
    }

    for (const item of items) {
      const productId = Number(item.productId);
      const qty = Math.floor(Number(item.quantity) || 0);
      if (!Number.isFinite(productId) || productId < 1 || qty < 1) {
        return NextResponse.json({ error: "Article invalide dans le panier." }, { status: 400 });
      }
      if (!item.size || !String(item.size).trim()) {
        return NextResponse.json(
          { error: `Taille manquante pour « ${item.product_name || "produit"} ».` },
          { status: 400 }
        );
      }
    }

    // Aggregate qty by productId+size for stock checks
    const demand = new Map<string, { productId: number; size: string; qty: number; name: string }>();
    for (const item of items) {
      const productId = Number(item.productId);
      const size = String(item.size).trim();
      const key = `${productId}::${size.toUpperCase()}`;
      const prev = demand.get(key);
      const qty = Math.floor(Number(item.quantity) || 0);
      if (prev) prev.qty += qty;
      else {
        demand.set(key, {
          productId,
          size,
          qty,
          name: item.product_name,
        });
      }
    }

    const productIds = [...new Set([...demand.values()].map((d) => d.productId))];
    const placeholders = productIds.map((_, i) => `$${i + 1}`).join(", ");
    const { rows: productRows } = await neonQuery<ProductStockRow>(
      `SELECT id, name, stock, sizes FROM products WHERE id IN (${placeholders})`,
      productIds
    );

    const byId = new Map(
      (productRows ?? []).map((r) => [Number(r.id), r] as const).filter(([id]) => Number.isFinite(id) && id > 0)
    );
    const nextByProduct = new Map<number, { sizes: SizeStock[]; total: number; name: string }>();

    for (const d of demand.values()) {
      const row = byId.get(d.productId);
      if (!row) {
        return NextResponse.json(
          { error: `Produit introuvable : ${d.name || d.productId}.` },
          { status: 400 }
        );
      }

      let state = nextByProduct.get(d.productId);
      if (!state) {
        const parsed = parseSizeStocks(row.sizes, Number(row.stock) || 0);
        if (parsed == null || parsed.length === 0) {
          return NextResponse.json(
            { error: `Rupture de stock pour « ${row.name} ».` },
            { status: 409 }
          );
        }
        state = { sizes: parsed.map((s) => ({ ...s })), total: totalSizeStock(parsed), name: row.name };
        nextByProduct.set(d.productId, state);
      }

      const decremented = decrementSizeStock(state.sizes, d.size, d.qty);
      if (!decremented) {
        return NextResponse.json(
          {
            error: `Stock insuffisant pour « ${state.name} » (taille ${d.size}).`,
          },
          { status: 409 }
        );
      }
      state.sizes = decremented.sizes;
      state.total = decremented.total;
    }

    const total = Number(body.total ?? 0);
    const subtotal = Number(body.subtotal ?? 0);
    const shipping = Number(body.shipping ?? 0);
    const discountAmount = Number(body.discountAmount ?? 0);

    const orderRes = await neonQuery<{ id: number }>(
      `INSERT INTO orders (
        full_name, email, phone_number, phone_number_2, address, city, governorate,
        coupon_code, discount_amount, total_price, status
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
      RETURNING id`,
      [
        fullName,
        email || null,
        phone,
        phone2 || null,
        address,
        city,
        governorate,
        body.couponCode?.trim() || null,
        discountAmount > 0 ? discountAmount : 0,
        total,
        "pending",
      ]
    );

    const orderId = orderRes.rows[0]?.id;
    if (!orderId) {
      return NextResponse.json({ error: "Commande non créée." }, { status: 500 });
    }

    for (const item of items) {
      await neonQuery(
        `INSERT INTO order_items (
          order_id, product_id, product_name, quantity, price, size, color
        ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          orderId,
          Number(item.productId),
          item.product_name,
          Math.floor(Number(item.quantity) || 0),
          Number(item.price),
          item.size ?? null,
          item.color ?? null,
        ]
      );
    }

    for (const [productId, state] of nextByProduct) {
      const sizesJson = JSON.stringify(serializeSizeStocks(state.sizes));
      await neonQuery(`UPDATE products SET sizes = $1::jsonb, stock = $2 WHERE id = $3`, [
        sizesJson,
        state.total,
        productId,
      ]);
    }

    const emailPayload: OrderEmailPayload = {
      to: email,
      fullName,
      phone,
      orderId,
      items: items.map((it) => ({
        product_name: it.product_name,
        quantity: it.quantity,
        price: it.price,
        size: it.size ?? null,
        color: it.color ?? null,
        image_url: it.image_url ?? null,
      })),
      subtotal,
      shipping,
      discount: discountAmount,
      total,
      address,
      city,
      governorate,
    };

    const emailResult = await sendOrderEmails(emailPayload);

    // Purchase (CAPI) + AppendClickAttribution when visitor came from a Meta ad click (_fbc).
    const referer = req.headers.get("referer") || undefined;
    const fromProductPage = Boolean(referer && /\/collection\//.test(referer));
    const forwarded = req.headers.get("x-forwarded-for");
    const clientIp = forwarded?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || undefined;
    void sendMetaOrderPurchase({
      orderId,
      total,
      email: email || undefined,
      phone,
      fullName,
      city,
      governorate,
      items: items.map((it) => ({
        productId: Number(it.productId),
        product_name: it.product_name,
        quantity: Math.floor(Number(it.quantity) || 0),
        price: Number(it.price),
      })),
      orderSource: fromProductPage ? "product_page" : "cart",
      eventSourceUrl: referer,
      fbc: typeof body.fbc === "string" ? body.fbc : undefined,
      fbp: typeof body.fbp === "string" ? body.fbp : undefined,
      clientIpAddress: clientIp,
      clientUserAgent: req.headers.get("user-agent") ?? undefined,
    });

    return NextResponse.json({
      success: true,
      orderId,
      emailsSent: emailResult.adminSent && (email ? emailResult.clientSent : true),
      adminEmailSent: emailResult.adminSent,
      clientEmailSent: emailResult.clientSent,
      adminEmailId: emailResult.adminId,
      clientEmailId: emailResult.clientId,
      emailWarning: emailResult.error,
      adminError: emailResult.adminError,
      clientError: emailResult.clientError,
    });
  } catch (err) {
    console.error("[place-order] unexpected error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erreur interne." },
      { status: 500 }
    );
  }
}
