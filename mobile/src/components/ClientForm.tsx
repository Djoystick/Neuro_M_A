import React, { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";

import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Surface";
import { TextField } from "@/components/ui/TextField";
import { spacing } from "@/theme";
import {
  validateClientCity,
  validateClientIndustry,
  validateClientName,
  validateClientNotes,
} from "@/utils/validation";

export type ClientFormValues = {
  name: string;
  industry: string;
  city: string;
  notes: string;
};

type Props = {
  initial?: Partial<ClientFormValues>;
  submitLabel: string;
  onSubmit: (values: ClientFormValues) => Promise<void>;
  onCancel?: () => void;
  onChange?: (values: ClientFormValues) => void;
};

type FieldErrors = Partial<Record<keyof ClientFormValues, string | null>>;

export function ClientForm({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
  onChange,
}: Props) {
  const [name, setName] = useState(initial?.name ?? "");
  const [industry, setIndustry] = useState(initial?.industry ?? "");
  const [city, setCity] = useState(initial?.city ?? "");
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    onChangeRef.current?.({ name, industry, city, notes });
  }, [name, industry, city, notes]);

  const submit = async () => {
    if (saving) return;
    const nextErrors: FieldErrors = {
      name: validateClientName(name),
      industry: validateClientIndustry(industry),
      city: validateClientCity(city),
      notes: validateClientNotes(notes),
    };
    setErrors(nextErrors);
    setFormError(null);
    if (nextErrors.name || nextErrors.industry || nextErrors.city || nextErrors.notes) {
      return;
    }

    setSaving(true);
    try {
      await onSubmit({
        name: name.trim(),
        industry: industry.trim(),
        city: city.trim(),
        notes: notes.trim(),
      });
    } catch (cause) {
      setFormError(
        cause instanceof Error ? cause.message : "Не удалось сохранить клиента",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={styles.form}>
      {formError ? <Notice tone="danger">{formError}</Notice> : null}

      <TextField
        label="Название"
        value={name}
        onChangeText={(value) => {
          setName(value);
          if (errors.name) setErrors((previous) => ({ ...previous, name: null }));
        }}
        error={errors.name}
        placeholder="Например: Кофейня «Восток»"
        autoCapitalize="sentences"
        returnKeyType="next"
      />
      <TextField
        label="Сфера"
        value={industry}
        onChangeText={(value) => {
          setIndustry(value);
          if (errors.industry) {
            setErrors((previous) => ({ ...previous, industry: null }));
          }
        }}
        error={errors.industry}
        hint="Необязательно · например: кофейня, стоматология, доставка"
        placeholder="Чем занимается клиент"
        returnKeyType="next"
      />
      <TextField
        label="Город"
        value={city}
        onChangeText={(value) => {
          setCity(value);
          if (errors.city) setErrors((previous) => ({ ...previous, city: null }));
        }}
        error={errors.city}
        hint="Необязательно"
        placeholder="Москва"
        returnKeyType="next"
      />
      <TextField
        label="Заметки"
        value={notes}
        onChangeText={(value) => {
          setNotes(value);
          if (errors.notes) setErrors((previous) => ({ ...previous, notes: null }));
        }}
        error={errors.notes}
        hint="Необязательно · важное о клиенте"
        placeholder="Особенности, цели, договорённости"
        multiline
        numberOfLines={4}
        maxLength={1000}
        inputStyle={styles.notesInput}
      />

      <View style={styles.actions}>
        <Button
          title={submitLabel}
          onPress={() => void submit()}
          loading={saving}
          disabled={saving}
        />
        {onCancel ? (
          <Button
            title="Отмена"
            variant="ghost"
            onPress={onCancel}
            disabled={saving}
          />
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  form: {
    gap: spacing.md,
  },
  notesInput: {
    minHeight: 96,
    textAlignVertical: "top",
  },
  actions: {
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
});
