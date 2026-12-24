import React, { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";

import { ClientForm, type ClientFormValues } from "@/components/ClientForm";
import { BackButton } from "@/components/ui/BackButton";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Screen } from "@/components/ui/Screen";
import {
  Badge,
  Divider,
  Heading,
  Kicker,
  Lead,
  Notice,
  Panel,
} from "@/components/ui/Surface";
import { TextField } from "@/components/ui/TextField";
import { useLocalData } from "@/db/LocalDataProvider";
import {
  documentErrorMessage,
  formatBytes,
  formatLabel,
  type ImportedDocumentSummary,
} from "@/features/documents";
import { colors, fonts, spacing } from "@/theme";
import { validateProjectName } from "@/utils/validation";

export default function ClientDetailScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id: string }>();
  const clientId = Array.isArray(params.id) ? params.id[0] : params.id;
  const {
    clients,
    updateClient,
    deleteClient,
    createProject,
    deleteProject,
    importDocument,
    listDocuments,
    deleteDocument,
  } = useLocalData();
  const [documents, setDocuments] = useState<ImportedDocumentSummary[]>([]);
  const [docBusy, setDocBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [projectName, setProjectName] = useState("");
  const [projectError, setProjectError] = useState<string | null>(null);
  const [projectBusy, setProjectBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const client = clients.find((item) => item.id === clientId);

  const loadDocuments = useCallback(async () => {
    if (!clientId) return;
    try {
      const rows = await listDocuments({ clientId });
      setDocuments(rows);
    } catch {
      // Client screen still works; document errors surface on actions.
    }
  }, [clientId, listDocuments]);

  useEffect(() => {
    void loadDocuments();
  }, [loadDocuments]);

  const goBack = () => {
    router.replace("/clients");
  };

  if (!client) {
    return (
      <Screen>
        <BackButton label="Клиенты" onPress={goBack} />
        <EmptyState
          icon="alert-circle"
          title="Клиент не найден"
          description="Возможно, он был удалён или данные ещё не загрузились."
          action={
            <Button
              title="К списку клиентов"
              onPress={() => router.replace("/clients")}
            />
          }
        />
      </Screen>
    );
  }

  const saveClient = async (values: ClientFormValues) => {
    await updateClient(client.id, values);
    setEditing(false);
  };

  const confirmDeleteClient = () => {
    Alert.alert(
      "Удалить клиента?",
      `«${client.name}» и все его проекты будут удалены с устройства.`,
      [
        { text: "Отмена", style: "cancel" },
        {
          text: "Удалить",
          style: "destructive",
          onPress: () => {
            void (async () => {
              setActionError(null);
              try {
                await deleteClient(client.id);
                router.replace("/clients");
              } catch (cause) {
                setActionError(
                  cause instanceof Error
                    ? cause.message
                    : "Не удалось удалить клиента",
                );
              }
            })();
          },
        },
      ],
    );
  };

  const addProject = async () => {
    if (projectBusy) return;
    const error = validateProjectName(projectName);
    setProjectError(error);
    if (error) return;
    setProjectBusy(true);
    setActionError(null);
    try {
      await createProject(client.id, projectName);
      setProjectName("");
    } catch (cause) {
      setProjectError(
        cause instanceof Error ? cause.message : "Не удалось добавить проект",
      );
    } finally {
      setProjectBusy(false);
    }
  };

  const confirmDeleteProject = (projectId: string, name: string) => {
    Alert.alert("Удалить проект?", `«${name}» будет удалён с устройства.`, [
      { text: "Отмена", style: "cancel" },
      {
        text: "Удалить",
        style: "destructive",
        onPress: () => {
          void (async () => {
            setActionError(null);
            try {
              await deleteProject(projectId);
            } catch (cause) {
              setActionError(
                cause instanceof Error
                  ? cause.message
                  : "Не удалось удалить проект",
              );
            }
          })();
        },
      },
    ]);
  };

  const handleImport = async () => {
    if (docBusy) return;
    setDocBusy(true);
    setActionError(null);
    try {
      const imported = await importDocument(client.id, null);
      if (!imported) return;
      await loadDocuments();
      router.push({
        pathname: "/import/[id]",
        params: {
          id: imported.id,
          from: "client",
          clientId: client.id,
        },
      });
    } catch (cause) {
      setActionError(documentErrorMessage(cause));
    } finally {
      setDocBusy(false);
    }
  };

  const confirmDeleteDocument = (docId: string, name: string) => {
    Alert.alert("Удалить документ?", `«${name}» будет удалён с устройства.`, [
      { text: "Отмена", style: "cancel" },
      {
        text: "Удалить",
        style: "destructive",
        onPress: () => {
          void (async () => {
            setActionError(null);
            try {
              await deleteDocument(docId);
              setDocuments((previous) =>
                previous.filter((item) => item.id !== docId),
              );
            } catch (cause) {
              setActionError(documentErrorMessage(cause));
            }
          })();
        },
      },
    ]);
  };

  const meta = [client.industry, client.city].filter(Boolean).join(" · ");

  return (
    <Screen>
      <BackButton label="Клиенты" onPress={goBack} />

      {editing ? (
        <>
          <View style={styles.header}>
            <Kicker>Клиент</Kicker>
            <Heading>Изменить клиента</Heading>
          </View>
          <ClientForm
            initial={{
              name: client.name,
              industry: client.industry,
              city: client.city,
              notes: client.notes,
            }}
            submitLabel="Сохранить"
            onSubmit={saveClient}
            onCancel={() => setEditing(false)}
          />
        </>
      ) : (
        <>
          <View style={styles.header}>
            <View style={styles.titleRow}>
              <Heading style={styles.title}>{client.name}</Heading>
              {client.isDemo ? <Badge label="Демо" tone="muted" /> : null}
            </View>
            {meta ? <Lead>{meta}</Lead> : null}
          </View>

          {actionError ? (
            <View style={styles.notice}>
              <Notice tone="danger">{actionError}</Notice>
            </View>
          ) : null}

          {client.notes ? (
            <Panel style={styles.notes}>
              <Kicker>Заметки</Kicker>
              <Text style={styles.notesText}>{client.notes}</Text>
            </Panel>
          ) : null}

          <View style={styles.actions}>
            <Button
              title="Запустить сотрудника"
              small
              onPress={() =>
                router.push({
                  pathname: "/studio",
                  params: { clientId: client.id },
                })
              }
              testID="client-run"
              tourId="client-run"
            />
            <Button
              title="Изменить"
              variant="secondary"
              small
              onPress={() => setEditing(true)}
            />
            <Button
              title="Удалить"
              variant="danger"
              small
              onPress={confirmDeleteClient}
            />
          </View>
        </>
      )}

      {!editing ? (
        <View style={[styles.section, styles.dossierSection]}>
          <View style={styles.sectionHead}>
            <Kicker>Досье</Kicker>
            <Feather name="briefcase" size={14} color={colors.muted} />
          </View>
          <Text style={styles.emptyProjects}>
            Соберите факты о клиенте автоматически по сайту, вопросами или
            вручную. Документ — необязательный источник. Тимлид передаст данные
            сотрудникам.
          </Text>
          <Button
            title="Открыть досье"
            variant="secondary"
            small
            onPress={() => router.push(`/dossier/${client.id}`)}
            testID="client-dossier"
          />
        </View>
      ) : null}

      <View style={styles.section}>
        <View style={styles.sectionHead}>
          <Kicker>Проекты</Kicker>
          <Text style={styles.count}>{client.projects.length}</Text>
        </View>

        {client.projects.length > 0 ? (
          <Panel padded={false}>
            {client.projects.map((project, index) => (
              <View key={project.id}>
                {index > 0 ? <Divider /> : null}
                <View style={styles.projectRow}>
                  <Pressable
                    style={styles.projectMain}
                    onPress={() => router.push(`/project/${project.id}`)}
                    accessibilityRole="button"
                    accessibilityLabel={`Открыть проект ${project.name}`}
                  >
                    <Feather name="folder" size={15} color={colors.muted} />
                    <Text style={styles.projectName} numberOfLines={1}>
                      {project.name}
                    </Text>
                    <Feather
                      name="chevron-right"
                      size={16}
                      color={colors.muted}
                    />
                  </Pressable>
                  <Pressable
                    style={styles.projectDelete}
                    onPress={() => confirmDeleteProject(project.id, project.name)}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel={`Удалить проект ${project.name}`}
                  >
                    <Feather name="trash-2" size={14} color={colors.muted} />
                  </Pressable>
                </View>
              </View>
            ))}
          </Panel>
        ) : (
          <Text style={styles.emptyProjects}>
            Проектов пока нет. Добавьте первый — например, «Сайт» или «Соцсети».
          </Text>
        )}

        <View style={styles.addProject}>
          <TextField
            label="Новый проект"
            value={projectName}
            onChangeText={(value) => {
              setProjectName(value);
              if (projectError) setProjectError(null);
            }}
            error={projectError}
            placeholder="Название проекта"
            returnKeyType="done"
            onSubmitEditing={() => void addProject()}
          />
          <Button
            title="Добавить проект"
            variant="secondary"
            small
            onPress={() => void addProject()}
            loading={projectBusy}
            disabled={projectBusy}
          />
        </View>
      </View>

      <View style={styles.section}>
        <View style={styles.sectionHead}>
          <Kicker>Документы</Kicker>
          <Text style={styles.count}>{documents.length}</Text>
        </View>
        {documents.length > 0 ? (
          <Panel padded={false}>
            {documents.map((doc, index) => (
              <View key={doc.id}>
                {index > 0 ? <Divider /> : null}
                <View style={styles.projectRow}>
                  <Pressable
                    style={styles.projectMain}
                    onPress={() =>
                      router.push({
                        pathname: "/import/[id]",
                        params: {
                          id: doc.id,
                          from: "client",
                          clientId: client.id,
                        },
                      })
                    }
                    accessibilityRole="button"
                    accessibilityLabel={`Открыть документ ${doc.fileName}`}
                  >
                    <Feather name="file-text" size={15} color={colors.muted} />
                    <View style={styles.docText}>
                      <Text style={styles.projectName} numberOfLines={1}>
                        {doc.fileName}
                      </Text>
                      <Text style={styles.docMeta}>
                        {formatLabel(doc.format)} · {formatBytes(doc.sizeBytes)}
                        {doc.projectId ? " · проект" : ""}
                      </Text>
                    </View>
                    <Feather
                      name="chevron-right"
                      size={16}
                      color={colors.muted}
                    />
                  </Pressable>
                  <Pressable
                    style={styles.projectDelete}
                    onPress={() =>
                      confirmDeleteDocument(doc.id, doc.fileName)
                    }
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel={`Удалить документ ${doc.fileName}`}
                  >
                    <Feather name="trash-2" size={14} color={colors.muted} />
                  </Pressable>
                </View>
              </View>
            ))}
          </Panel>
        ) : (
          <Text style={styles.emptyProjects}>
            Документов пока нет. Это необязательный источник: можно собрать
            досье по сайту или вопросами. HTML, Word и Excel разбираются на
            телефоне.
          </Text>
        )}
        <Button
          title="Импортировать документ"
          variant="secondary"
          small
          onPress={() => void handleImport()}
          loading={docBusy}
          disabled={docBusy}
          testID="client-import-document"
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    flexWrap: "wrap",
  },
  title: {
    flexShrink: 1,
  },
  notice: {
    marginBottom: spacing.sm,
  },
  notes: {
    marginBottom: spacing.sm,
    gap: spacing.xs,
  },
  notesText: {
    fontFamily: fonts.sans,
    fontSize: 13,
    lineHeight: 19,
    color: colors.inkDim,
  },
  actions: {
    flexDirection: "row",
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  section: {
    gap: spacing.sm,
  },
  dossierSection: {
    marginBottom: spacing.lg,
  },
  sectionHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  count: {
    fontFamily: fonts.mono,
    fontSize: 10,
    color: colors.muted,
  },
  projectRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  projectMain: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.md,
    paddingLeft: spacing.lg,
    paddingRight: spacing.sm,
  },
  projectName: {
    flex: 1,
    fontFamily: fonts.sans,
    fontSize: 14,
    fontWeight: "600",
    color: colors.ink,
  },
  docText: {
    flex: 1,
    gap: 1,
  },
  docMeta: {
    fontFamily: fonts.mono,
    fontSize: 9,
    letterSpacing: 0.3,
    color: colors.muted,
  },
  projectDelete: {
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
  },
  emptyProjects: {
    fontFamily: fonts.sans,
    fontSize: 12,
    lineHeight: 17,
    color: colors.muted,
  },
  addProject: {
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
});
