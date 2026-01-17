import type { LoaderFunctionArgs, ActionFunctionArgs } from "@remix-run/node";
import { useState, useEffect } from "react";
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
  TextField,
} from "@shopify/polaris";
import { authenticate } from "../shopify.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin } = await authenticate.admin(request);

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
        collections(first: 50) {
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
    definitions: responseJson.data.metafieldDefinitions.edges.map((edge: any) => edge.node),
    collections: responseJson.data.collections.edges.map((edge: any) => edge.node),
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
  
  if (responseJson.data.metafieldsSet.userErrors.length > 0) {
      return json({ status: "error", errors: responseJson.data.metafieldsSet.userErrors });
  }

  return json({ status: "success" });
};


interface FilterConfig {
  id: string;
  label: string;
  namespace: string;
  key: string;
}

export default function Filters() {
  const { definitions, collections } = useLoaderData<typeof loader>();
  const submit = useSubmit();
  const navigation = useNavigation();
  const isLoading = navigation.state === "submitting";

  const [selectedCollection, setSelectedCollection] = useState<any>(null);
  const [selectedFilters, setSelectedFilters] = useState<FilterConfig[]>([]);

  useEffect(() => {
    if (selectedCollection) {
      if (selectedCollection.filterConfig?.value) {
        try {
          const parsed = JSON.parse(selectedCollection.filterConfig.value);
          if (Array.isArray(parsed) && parsed.length > 0) {
             if (typeof parsed[0] === 'string') {
                // Migrate from old string[] format
                const migrated = parsed.map((id: string) => {
                    const def = definitions.find((d: any) => d.id === id);
                    return { 
                      id, 
                      label: def ? def.name : "",
                      namespace: def ? def.namespace : "",
                      key: def ? def.key : ""
                    };
                });
                setSelectedFilters(migrated);
             } else {
                // New object format - ensure we hydrate missing fields if migrating from v2 (id, label only)
                const hydrated = parsed.map((p: any) => {
                   if (!p.namespace || !p.key) {
                      const def = definitions.find((d: any) => d.id === p.id);
                      return {
                        ...p,
                        namespace: def ? def.namespace : p.namespace,
                        key: def ? def.key : p.key
                      };
                   }
                   return p;
                });
                setSelectedFilters(hydrated);
             }
          } else {
             setSelectedFilters([]);
          }
        } catch (e) {
          setSelectedFilters([]);
        }
      } else {
        setSelectedFilters([]);
      }
    }
  }, [selectedCollection, definitions]);

  const handleToggle = (def: any) => {
    setSelectedFilters((prev) => {
      const exists = prev.find((f) => f.id === def.id);
      if (exists) {
        return prev.filter((f) => f.id !== def.id);
      } else {
        return [...prev, { 
          id: def.id, 
          label: def.name,
          namespace: def.namespace,
          key: def.key
        }];
      }
    });
  };

  const handleLabelChange = (id: string, newLabel: string) => {
    setSelectedFilters((prev) => 
      prev.map((f) => f.id === id ? { ...f, label: newLabel } : f)
    );
  };

  const handleSave = () => {
    if (!selectedCollection) return;
    
    const formData = new FormData();
    formData.append("collectionId", selectedCollection.id);
    formData.append("selectedFilters", JSON.stringify(selectedFilters));
    
    submit(formData, { method: "post" });
  };

  return (
    <Page title="Filter Management">
      <Layout>
        <Layout.Section variant="oneThird">
          <Card padding="0">
            <ResourceList
              items={collections}
              renderItem={(item) => {
                const isSelected = selectedCollection?.id === item.id;
                return (
                  <ResourceItem
                    id={item.id}
                    onClick={() => setSelectedCollection(item)}
                    accessibilityLabel={`Select ${item.title}`}
                    persistActions
                    name={item.title}
                  >
                    <Text fontWeight={isSelected ? "bold" : "regular"} as="span">
                      {item.title}
                    </Text>
                  </ResourceItem>
                );
              }}
            />
          </Card>
        </Layout.Section>
        <Layout.Section>
          <Card>
            <BlockStack gap="400">
               {!selectedCollection ? (
                 <Box padding="400">
                   <Text as="p" tone="subdued">Select a collection to manage its filters.</Text>
                 </Box>
               ) : (
                 <>
                   <Text variant="headingMd" as="h2">
                     Filters for {selectedCollection.title}
                   </Text>
                   <Box>
                      <BlockStack gap="400">
                        {definitions.length === 0 ? (
                           <Text as="p">No product metafield definitions found.</Text>
                        ) : (
                          definitions.map((def: any) => {
                            const selectedConfig = selectedFilters.find(f => f.id === def.id);
                            const isChecked = !!selectedConfig;

                            return (
                              <Box key={def.id}>
                                <BlockStack gap="200">
                                  <Checkbox
                                    label={`${def.name} (${def.namespace}.${def.key})`}
                                    checked={isChecked}
                                    onChange={() => handleToggle(def)}
                                  />
                                  {isChecked && (
                                    <Box paddingInlineStart="400">
                                      <TextField
                                        label="Display Label"
                                        value={selectedConfig.label}
                                        onChange={(val) => handleLabelChange(def.id, val)}
                                        autoComplete="off"
                                        helpText="This is how the filter will appear to customers in this collection."
                                      />
                                    </Box>
                                  )}
                                </BlockStack>
                              </Box>
                            );
                          })
                        )}
                      </BlockStack>
                   </Box>
                   <InlineStack align="end">
                     <Button 
                       variant="primary" 
                       onClick={handleSave} 
                       loading={isLoading}
                     >
                       Save Configuration
                     </Button>
                   </InlineStack>
                 </>
               )}
            </BlockStack>
          </Card>
        </Layout.Section>
      </Layout>
    </Page>
  );
}
