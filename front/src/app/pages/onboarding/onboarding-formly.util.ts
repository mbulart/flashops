import { FormlyFieldConfig } from '@ngx-formly/core';
import { OnboardingFormField } from '../../core/models/onboarding.models';

const SPECIAL = new Set([
  'geo-cascade',
  'services-choice',
  'outlets-array',
  'documents-upload',
  'recap',
]);

export function toFormlyFields(
  fields: OnboardingFormField[],
  options?: { preview?: boolean; optionMap?: Record<string, Array<{ value: string; label: string }>> }
): FormlyFieldConfig[] {
  const preview = !!options?.preview;
  const optionMap = options?.optionMap || {};

  return (fields || []).map((field) => {
    if (SPECIAL.has(field.type)) {
      return {
        key: field.key,
        className: field.className || 'col-12',
        template: preview
          ? `<div class="alert alert-light border mb-0 py-2 small"><strong>${escapeHtml(field.label)}</strong><div class="text-muted">Type métier « ${escapeHtml(field.type)} » — rendu natif dans le parcours public (prévisualisation fichiers incluse).</div></div>`
          : undefined,
        type: preview ? undefined : field.type,
        props: {
          label: field.label,
          required: !!field.required,
          ...(field.props || {}),
        },
      } as FormlyFieldConfig;
    }

    const type = mapType(field.type);
    const config: FormlyFieldConfig = {
      key: nestedKey(field.key),
      type,
      className: field.className || 'col-md-6',
      props: {
        label: field.label,
        required: !!field.required,
        placeholder: field.label,
      },
    };

    if (field.type === 'select' || field.type === 'email' || field.type === 'tel') {
      if (field.type === 'email' || field.type === 'tel') {
        config.props = { ...config.props, type: field.type };
      }
    }

    if (field.type === 'select') {
      config.props = {
        ...config.props,
        options: optionMap[field.optionsSource || ''] || [
          { value: '', label: '— Sélectionner —' },
        ],
      };
    }

    if (field.type === 'textarea') {
      config.props = { ...config.props, rows: 3 };
    }

    return config;
  });
}

function mapType(type: string): string {
  switch (type) {
    case 'textarea':
      return 'textarea';
    case 'select':
      return 'select';
    case 'email':
    case 'tel':
    case 'input':
    default:
      return 'input';
  }
}

/** Formly supports nested keys via dot path string. */
function nestedKey(key: string): string {
  return key || 'field';
}

function escapeHtml(value: string): string {
  return (value || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
