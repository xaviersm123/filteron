import type {LoaderFunctionArgs} from "@remix-run/node";
import {json} from "@remix-run/node";
import shopify, { apiVersion } from "../shopify.server";
import prisma from "../db.server";

const LOCATION_NAMES: Record<string, string> = {
  "gid://shopify/Location/109501579567": "Marietta",
  "gid://shopify/Location/85809627439": "Norcross",
};

export const loader = async ({request}: LoaderFunctionArgs) => {
  try {
  const url = new URL(request.url);
  const variantIdParam = url.searchParams.get("variantId");
  const locationIdsParam = url.searchParams.get("locationIds");
  const shopParam = url.searchParams.get("shop");

  if (!variantIdParam || !locationIdsParam) {
    return json({error: "Missing variantId or locationIds"}, {status: 400});
  }

  const token = process.env.INVENTORY_PROXY_TOKEN;
  if (token && request.headers.get("x-inventory-token") !== token) {
    return json({error: "Unauthorized"}, {status: 401});
  }

  const toGid = (id: string, type: string) =>
    id.startsWith("gid://") ? id : `gid://shopify/${type}/${id}`;

  const variantId = toGid(variantIdParam, "ProductVariant");
  const locationIds = locationIdsParam
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean)
    .map((id) => toGid(id, "Location"));

  const session = await prisma.session.findFirst({
    where: {
      isOnline: false,
      ...(shopParam ? {shop: shopParam} : {}),
    },
  });

  if (!session) {
    return json({error: "No offline session available"}, {status: 401});
  }

  try {
    const { admin } = await shopify.unauthenticated.admin(session.shop);
    const query = `#graphql
      query InventoryLevels($id: ID!) {
        productVariant(id: $id) {
          id
          sku
          inventoryItem {
            inventoryLevels(first: 50) {
              edges {
                node {
                  quantities(names: ["available"]) {
                    name
                    quantity
                  }
                  location {
                    id
                  }
                }
              }
            }
          }
        }
      }
    `;

    const response = await admin.graphql(query, {
      variables: {
        id: variantId,
      },
    });

    const responseJson = await response.json();
    const data = responseJson.data;

    const levels =
      data?.productVariant?.inventoryItem?.inventoryLevels?.edges ?? [];

    const locations = levels
      .filter((edge: any) => locationIds.includes(edge.node.location.id))
      .map((edge: any) => {
      const available = edge.node.quantities?.find((q: any) => q.name === "available")?.quantity ?? 0;
      
      // Map known location IDs to names, fallback to "Store Location" if unknown
      const name = LOCATION_NAMES[edge.node.location.id] || "Store Location";
      
      return {
        id: edge.node.location.id,
        name,
        available,
      };
    });

    return json({
      variantId: data?.productVariant?.id,
      sku: data?.productVariant?.sku,
      locations,
    });
  } catch (error: any) {
    console.error("Inventory API logic failed:", error);
    throw error; // Let the outer catch handle formatting
  }

  } catch (error: any) {
    console.error("Inventory API Error:", error);
    
    let details = String(error);
    if (error instanceof Response) {
      try {
        const text = await error.text();
        details = `Response ${error.status}: ${text}`;
      } catch (e) {
        details = `Response ${error.status}`;
      }
    }

    return json({
      error: "Internal Server Error", 
      message: error instanceof Error ? error.message : String(error),
      details,
      stack: error instanceof Error ? error.stack : undefined
    }, {status: 500});
  }
};
