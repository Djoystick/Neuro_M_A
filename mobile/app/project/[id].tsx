import React, { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";

import { BackButton } from "@/components/ui/BackButton";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Screen } from "@/components/ui/Screen";
import {
  Divider,
  Heading,
  Kicker,
  Lead,
  Notice,
  Panel,
} from "@/components/ui/Surface";
import { useLocalData } from "@/db/LocalDataProvider";
import {
  documentErrorMessage,
  formatBytes,
  formatLabel,
  type ImportedDocumentSummary,
} from "@/features/documents";
import { colors, fonts, spacing } from "@/theme";
import { TourTarget } from "@/tour/TourTarget";

export default function ProjectDetailScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id: string }>();
  const projectId = Array.isArray(params.id) ? params.id[0] : params.id;
  const { clients, importDocument, listDocuments } = useLocalData();
  const [documents, setDocuments] = useState<ImportedDocumentSummary[]>([]);
  const [docBusy, setDocBusy] = useState(false);
  const [docError, setDocError] = useState<string | null>(null);

  const client = clients.find((item) =>
    item.projects.some((project) => project.id === projectId),
  );
  const project = client?.projects.find((item) => item.id === projectId);

  const loadDocuments = useCallback(async () => {
    if (!projectId) return;
    try {
      const rows = await listDocuments({ projectId });
      setDocuments(rows);
    } catch {
      // Project screen still renders; action errors cover file operations.
    }
  }, [projectId, listDocuments]);

  useEffect(() => {
    void loadDocuments();
  }, [loadDocuments]);

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else if (client) router.replace(`/client/${client.id}`);
    else router.replace("/clients");
  };

  if (!client || !project) {
    return (
      <Screen>
        <BackButton label="Клиенты" onPress={goBack} />
        <EmptyState
          icon="alert-circle"
          title="Проект не найден"
          description="Возможно, он был удалён."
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

  const handleImport = async () => {
    if (docBusy) return;
    setDocBusy(true);
    setDocError(null);
    try {
      const imported = await importDocument(client.id, project.id);
      if (!imported) return;
      await loadDocuments();
      router.push({
        pathname: "/import/[id]",
        params: {
          id: imported.id,
          from: "project",
          projectId: project.id,
          clientId: client.id,
        },
      });
    } catch (cause) {
      setDocError(documentErrorMessage(cause));
    } finally {
      setDocBusy(false);
    }
  };

  return (
    <Screen>
      <BackButton label={client.name} onPress={goBack} />

      <TourTarget id="project-header">
        <View style={styles.header}>
          <Kicker>{client.name}</Kicker>
          <Heading>{project.name}</Heading>
          <Lead>
            Документы проекта разбираются на телефоне: вы видите, что
            прочитано, до того как отправить блоки в досье.
          </Lead>
        </View>
      </TourTarget>

      {docError ? (
        <Notice tone="danger" style={styles.notice}>
          {docError}
        </Notice>
      ) : null}

      <View style={styles.section}>
        <View style={styles.sectionHead}>
          <Kicker>Документы проекта</Kicker>
          <Text style={styles.count}>{documents.length}</Text>
        </View>
        {documents.length > 0 ? (
          <Panel padded={false}>
            {documents.map((doc, index) => (
              <View key={doc.id}>
                {index > 0 ? <Divider /> : null}
                <Pressable
                  style={styles.docRow}
                  onPress={() =>
                    router.push({
                      pathname: "/import/[id]",
                      params: {
                        id: doc.id,
                        from: "project",
                        projectId: project.id,
                        clientId: client.id,
                      },
                    })
                  }
                  accessibilityRole="button"
                  accessibilityLabel={`Открыть документ ${doc.fileName}`}
                >
                  <Feather name="file-text" size={15} color={colors.muted} />
                  <View style={styles.docText}>
                    <Text style={styles.docName} numberOfLines={1}>
                      {doc.fileName}
                    </Text>
                    <Text style={styles.docMeta}>
                      {formatLabel(doc.format)} · {formatBytes(doc.sizeBytes)}
                    </Text>
                  </View>
                  <Feather
                    name="chevron-right"
                    size={16}
                    color={colors.muted}
                  />
                </Pressable>
              </View>
            ))}
          </Panel>
        ) : (
          <Text style={styles.body}>
            Документов пока нет. Подойдут HTML, Word и Excel до 20 МБ.
          </Text>
        )}
        <Button
          title="Импортировать документ"
          variant="secondary"
          small
          onPress={() => void handleImport()}
          loading={docBusy}
          disabled={docBusy}
          testID="project-import-document"
        />
      </View>

      <View style={styles.actions}>
        <Button
          title="Запустить сотрудника"
          onPress={() =>
            router.push({
              pathname: "/studio",
              params: { clientId: client.id, projectId: project.id },
            })
          }
          testID="project-run"
        />
        <Button
          title="К клиенту"
          variant="secondary"
          onPress={() => router.replace(`/client/${client.id}`)}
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
  notice: {
    marginBottom: spacing.md,
  },
  section: {
    gap: spacing.sm,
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
  docRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
  },
  docText: {
    flex: 1,
    gap: 1,
  },
  docName: {
    fontFamily: fonts.sans,
    fontSize: 14,
    fontWeight: "600",
    color: colors.ink,
  },
  docMeta: {
    fontFamily: fonts.mono,
    fontSize: 9,
    letterSpacing: 0.3,
    color: colors.muted,
  },
  body: {
    fontFamily: fonts.sans,
    fontSize: 13,
    lineHeight: 19,
    color: colors.inkDim,
  },
  actions: {
    gap: spacing.sm,
  },
});
