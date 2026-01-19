import type { LoaderFunctionArgs, ActionFunctionArgs } from "@remix-run/node";
import { useState, useCallback, useMemo, useEffect } from "react";
import { json } from "@remix-run/node";
import { useLoaderData, useSubmit, useNavigation, useActionData } from "@remix-run/react";
import {
  Page,
  Layout,
  Card,
  ResourceList,
  ResourceItem,
  Text,
  BlockStack,
  Checkbox,
  Button,
  Box,
  InlineStack,
  Pagination,
  Filters as PolarisFilters,
  TextField,
  Toast,
  Frame,
} from "@shopify/polaris";
import { authenticate } from "../shopify.server";

const PRODUCT_TYPE_KEY = "product_type";
const PRODUCT_TYPE_DEFINITION = {
  id: "product_type",
  name: "Product Type",
  key: PRODUCT_TYPE_KEY,
  namespace: "custom",
  description: "Built-in Shopify product type",
};

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin } = await authenticate.admin(request);
  const url = new URL(request.url);
  
  // Get query params for pagination and search
  const endCursor = url.searchParams.get("after") || null;
  const startCursor = url.searchParams.get("before") || null;
  const query = url.searchParams.get("query") || "";

  // Prepare pagination args
  let paginationArgs = "first: 50";
  if (endCursor) {
    paginationArgs = `first: 50, after: "${endCursor}"`;
  } else if (startCursor) {
    paginationArgs = `last: 50, before: "${startCursor}"`;
  }

  // Add search query if provided - properly escaped for GraphQL
  const queryArg = query ? `, query: "title:*${query.replace(/"/g, '\\"')}*"` : "";

  const response = await admin.graphql(
    `#graphql
      query GetData {
        metafieldDefinitions(ownerType: PRODUCT, first: 250) {
          edges {
            node {
              id
              name
              key
              namespace
              description
            }
          }
        }
        collections(${paginationArgs}${queryArg}) {
          pageInfo {
            hasNextPage
            hasPreviousPage
            startCursor
            endCursor
          }
          edges {
            node {
              id
              title
              handle
              filterConfig: metafield(namespace: "custom_filters", key: "configuration") {
                id
                value
              }
            }
          }
        }
      }
    `
  );

  const responseJson = await response.json();

  const definitionsFromApi =
    responseJson.data?.metafieldDefinitions?.edges?.map((edge: any) => edge.node) || [];
  const hasProductType = definitionsFromApi.some(
    (def: any) => def.key === PRODUCT_TYPE_KEY && def.namespace === "custom"
  );
  const definitions = hasProductType
    ? definitionsFromApi
    : [...definitionsFromApi, PRODUCT_TYPE_DEFINITION];

  return json({
    definitions,
    collections: responseJson.data?.collections?.edges?.map((edge: any) => edge.node) || [],
    pageInfo: responseJson.data?.collections?.pageInfo || { hasNextPage: false, hasPreviousPage: false },
    query
  });
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin } = await authenticate.admin(request);
  const formData = await request.formData();
  
  const collectionId = formData.get("collectionId");
  const selectedFilters = formData.get("selectedFilters");
  
  if (!collectionId) {
     return json({ status: "error", message: "No collection selected" });
  }

  const response = await admin.graphql(
    `#graphql
      mutation SaveFilterConfig($metafields: [MetafieldsSetInput!]!) {
        metafieldsSet(metafields: $metafields) {
          userErrors {
            field
            message
          }
          metafields {
            id
            value
          }
        }
      }
    `,
    {
      variables: {
        metafields: [
          {
            ownerId: collectionId,
            namespace: "custom_filters",
            key: "configuration",
            type: "json",
            value: selectedFilters
          }
        ]
      }
    }
  );

  const responseJson = await response.json();
  const userErrors = responseJson.data?.metafieldsSet?.userErrors || [];

  if (userErrors.length > 0) {
    return json({ status: "error", message: userErrors[0].message || "Failed to save configuration" });
  }

  return json({ status: "success", message: "Filter configuration saved" });
};

export default function Filters() {
  const { definitions, collections, pageInfo, query } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const submit = useSubmit();
  const navigation = useNavigation();
  
  const [selectedCollection, setSelectedCollection] = useState<any>(null);
  const [selectedFilters, setSelectedFilters] = useState<Record<string, string>>({});
  const [queryValue, setQueryValue] = useState(query);
  const [toastActive, setToastActive] = useState(false);
  const [toastContent, setToastContent] = useState("");
  const [toastError, setToastError] = useState(false);

  const isLoading = navigation.state === "submitting";

  const definitionByKey = useMemo(() => {
    return new Map<string, string>(
      definitions.map((def: any) => [String(def.key), String(def.name)])
    );
  }, [definitions]);

  // Debounced search submit
  const handleSearchChange = useCallback((value: string) => {
    setQueryValue(value);
  }, []);

  const handleQueryClear = useCallback(() => {
    setQueryValue("");
    submit({ query: "" }, { method: "get" });
  }, [submit]);

  // We need to trigger the search when the user stops typing
  const executeSearch = () => {
     submit({ query: queryValue }, { method: "get" });
  }

  const handlePagination = (cursor: string, direction: "before" | "after") => {
    submit(
      { 
        [direction]: cursor,
        query: queryValue 
      }, 
      { method: "get" }
    );
  };

  const handleCollectionSelect = (collection: any) => {
    setSelectedCollection(collection);
    
    // Parse existing config
    let currentConfig: any[] = [];
    if (collection.filterConfig?.value) {
      try {
        currentConfig = JSON.parse(collection.filterConfig.value);
      } catch (e) {
        console.error("Failed to parse config", e);
      }
    }

    const nextFilters: Record<string, string> = {};
    const normalizeKey = (key: string) =>
      key === "custom.product_type" ? PRODUCT_TYPE_KEY : key;

    if (Array.isArray(currentConfig)) {
      currentConfig.forEach((item) => {
        if (typeof item === "string") {
          const normalizedKey = normalizeKey(item);
          nextFilters[normalizedKey] =
            (definitionByKey.get(normalizedKey) ?? String(item)) as string;
        } else if (item?.key) {
          const normalizedKey = normalizeKey(item.key);
          nextFilters[normalizedKey] =
            item.label || definitionByKey.get(normalizedKey) || String(item.key);
        }
      });
    }

    if (!nextFilters[PRODUCT_TYPE_KEY]) {
      nextFilters[PRODUCT_TYPE_KEY] = PRODUCT_TYPE_DEFINITION.name;
    }

    setSelectedFilters(nextFilters);
  };

  const toggleFilter = (key: string, defaultLabel: string) => {
    if (key === PRODUCT_TYPE_KEY) return;
    const nextFilters = { ...selectedFilters };
    if (Object.prototype.hasOwnProperty.call(nextFilters, key)) {
      delete nextFilters[key];
    } else {
      nextFilters[key] = defaultLabel;
    }
    setSelectedFilters(nextFilters);
  };

  const updateLabel = (key: string, label: string) => {
    setSelectedFilters((prev) => ({
      ...prev,
      [key]: label,
    }));
  };

  const saveConfig = () => {
    if (!selectedCollection) return;

    const payload = Object.entries(selectedFilters).map(([key, label]) => ({
      key,
      label: label || definitionByKey.get(key) || key,
    }));

    if (!payload.some((item) => item.key === PRODUCT_TYPE_KEY)) {
      payload.push({
        key: PRODUCT_TYPE_KEY,
        label: PRODUCT_TYPE_DEFINITION.name,
      });
    }

    submit({
      collectionId: selectedCollection.id,
      selectedFilters: JSON.stringify(payload)
    }, { method: "post" });
  };

  useEffect(() => {
    if (actionData?.status) {
      setToastContent(actionData.message || "Saved");
      setToastError(actionData.status === "error");
      setToastActive(true);
    }
  }, [actionData]);

  return (
    <Frame>
      <Page title="Collection Filter Manager" fullWidth>
        {toastActive && (
          <Toast
            content={toastContent}
            error={toastError}
            onDismiss={() => setToastActive(false)}
          />
        )}
        <Layout>
          <Layout.Section variant="oneThird">
            <Card>
              <BlockStack gap="400">
                <Text as="h2" variant="headingMd">Collections</Text>
                
                <Box paddingBlockEnd="200">
                  <div style={{ display: 'flex', gap: '8px' }}>
                      <div style={{ flexGrow: 1 }}>
                          <PolarisFilters
                              queryValue={queryValue}
                              filters={[]}
                              appliedFilters={[]}
                              onQueryChange={handleSearchChange}
                              onQueryClear={handleQueryClear}
                              onClearAll={handleQueryClear}
                              hideQueryField={false}
                          />
                      </div>
                      <Button onClick={executeSearch}>Search</Button>
                  </div>
                </Box>

                <ResourceList
                  items={collections}
                  renderItem={(item: any) => {
                    const isSelected = selectedCollection?.id === item.id;
                    return (
                      <ResourceItem
                        id={item.id}
                        onClick={() => handleCollectionSelect(item)}
                        accessibilityLabel={`View filters for ${item.title}`}
                        persistActions
                      >
                        <Text as="span" fontWeight={isSelected ? "bold" : "regular"} tone={isSelected ? "success" : undefined}>
                          {item.title}
                        </Text>
                      </ResourceItem>
                    );
                  }}
                />
                
                <Box padding="400">
                  <InlineStack align="center">
                      <Pagination
                      hasPrevious={pageInfo.hasPreviousPage}
                      onPrevious={() => {
                          if (pageInfo.hasPreviousPage) handlePagination(pageInfo.startCursor, "before");
                      }}
                      hasNext={pageInfo.hasNextPage}
                      onNext={() => {
                          if (pageInfo.hasNextPage) handlePagination(pageInfo.endCursor, "after");
                      }}
                      />
                  </InlineStack>
                </Box>
              </BlockStack>
            </Card>
          </Layout.Section>

          <Layout.Section>
            <Card>
              <BlockStack gap="400">
                <InlineStack align="space-between">
                   <Text as="h2" variant="headingMd">
                    {selectedCollection ? `Filters for: ${selectedCollection.title}` : "Select a collection to edit"}
                   </Text>
                   {selectedCollection && (
                      <Button 
                        variant="primary" 
                        onClick={saveConfig} 
                        loading={isLoading}
                      >
                        Save Config
                      </Button>
                   )}
                </InlineStack>

                {selectedCollection ? (
                  <Box paddingBlockStart="400">
                     <BlockStack gap="200">
                        {definitions.length === 0 ? (
                          <Text as="p" tone="subdued">No product metafield defintions found. Create them in Shopify Admin &gt; Settings &gt; Custom Data.</Text>
                        ) : (
                          definitions.map((def: any) => {
                            const isProductType =
                              def.namespace === "custom" && def.key === PRODUCT_TYPE_KEY;
                            const isSelected =
                              isProductType || Object.prototype.hasOwnProperty.call(selectedFilters, def.key);
                            const labelValue = selectedFilters[def.key] ?? def.name;

                            return (
                              <BlockStack key={def.id} gap="100">
                                <Checkbox
                                  label={
                                    <InlineStack gap="200">
                                      <Text as="span" fontWeight="bold">{def.name}</Text>
                                      <Text as="span" tone="subdued">({def.namespace}.{def.key})</Text>
                                    </InlineStack>
                                  }
                                  checked={isSelected}
                                  disabled={isProductType}
                                  onChange={() => toggleFilter(def.key, def.name)}
                                />
                                {isSelected && (
                                  <Box paddingInlineStart="600">
                                    <TextField
                                      label="Label"
                                      value={labelValue}
                                      onChange={(value) => updateLabel(def.key, value)}
                                      autoComplete="off"
                                      helpText="This is the label shown in your storefront filters."
                                    />
                                  </Box>
                                )}
                              </BlockStack>
                            );
                          })
                        )}
                     </BlockStack>
                  </Box>
                ) : (
                  <Box padding="800">
                    <BlockStack align="center" inlineAlign="center">
                      <Text as="p" tone="subdued">Select a collection from the list to configure its filters.</Text>
                    </BlockStack>
                  </Box>
                )}
              </BlockStack>
            </Card>
          </Layout.Section>
        </Layout>
      </Page>
    </Frame>
  );
}
