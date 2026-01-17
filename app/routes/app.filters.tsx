import type { LoaderFunctionArgs, ActionFunctionArgs } from "@remix-run/node";
import { useState, useCallback } from "react";
import { json } from "@remix-run/node";
import { useLoaderData, useSubmit, useNavigation } from "@remix-run/react";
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
} from "@shopify/polaris";
import { authenticate } from "../shopify.server";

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

  return json({
    definitions: responseJson.data?.metafieldDefinitions?.edges?.map((edge: any) => edge.node) || [],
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
  return json({ status: "success", data: responseJson });
};

export default function Filters() {
  const { definitions, collections, pageInfo, query } = useLoaderData<typeof loader>();
  const submit = useSubmit();
  const navigation = useNavigation();
  
  const [selectedCollection, setSelectedCollection] = useState<any>(null);
  const [selectedFilters, setSelectedFilters] = useState<Set<string>>(new Set());
  const [queryValue, setQueryValue] = useState(query);

  const isLoading = navigation.state === "submitting";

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
    let currentConfig: string[] = [];
    if (collection.filterConfig?.value) {
      try {
        currentConfig = JSON.parse(collection.filterConfig.value);
      } catch (e) {
        console.error("Failed to parse config", e);
      }
    }
    setSelectedFilters(new Set(currentConfig));
  };

  const toggleFilter = (key: string) => {
    const newFilters = new Set(selectedFilters);
    if (newFilters.has(key)) {
      newFilters.delete(key);
    } else {
      newFilters.add(key);
    }
    setSelectedFilters(newFilters);
  };

  const saveConfig = () => {
    if (!selectedCollection) return;

    submit({
      collectionId: selectedCollection.id,
      selectedFilters: JSON.stringify(Array.from(selectedFilters))
    }, { method: "post" });
  };

  return (
    <Page title="Collection Filter Manager" fullWidth>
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
                        definitions.map((def: any) => (
                          <Checkbox
                            key={def.id}
                            label={
                              <InlineStack gap="200">
                                <Text as="span" fontWeight="bold">{def.name}</Text>
                                <Text as="span" tone="subdued">({def.namespace}.{def.key})</Text>
                              </InlineStack>
                            }
                            checked={selectedFilters.has(def.key)}
                            onChange={() => toggleFilter(def.key)}
                          />
                        ))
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
  );
}
