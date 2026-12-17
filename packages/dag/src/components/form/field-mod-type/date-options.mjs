export function dateOptions(translate) {
  return [
    { label: translate('packages_dag_field_mod_type_datetime'), value: 'Date' },
    { label: translate('packages_dag_field_mod_type_date'), value: 'DateOnly' },
    { label: translate('packages_dag_field_mod_type_time'), value: 'TimeOnly' },
  ]
}
