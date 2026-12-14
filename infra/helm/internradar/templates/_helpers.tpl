{{- define "internradar.fullname" -}}
{{- printf "%s" .Release.Name | trunc 50 | trimSuffix "-" -}}
{{- end -}}

{{- define "internradar.labels" -}}
app.kubernetes.io/name: internradar
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/version: {{ .Values.image.tag | quote }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
helm.sh/chart: {{ .Chart.Name }}-{{ .Chart.Version }}
internradar/environment: {{ .Values.environment }}
{{- end -}}

{{- define "internradar.selector" -}}
app.kubernetes.io/name: internradar
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end -}}

{{- define "internradar.image" -}}
{{ .Values.image.repository }}:{{ .Values.image.tag }}
{{- end -}}

{{/* Environment shared by the API, worker and migration job. */}}
{{- define "internradar.env" -}}
envFrom:
  - configMapRef:
      name: {{ include "internradar.fullname" . }}-config
  - secretRef:
      name: {{ .Values.secrets.existingSecret }}
env:
  - name: OTEL_RESOURCE_ATTRIBUTES
    value: deployment.environment={{ .Values.environment }},service.version={{ .Values.image.tag }}
{{- end -}}

{{/* The API and worker reach Postgres through PgBouncer when it is enabled (#71).
     The migration job keeps the direct connection from the Secret. */}}
{{- define "internradar.appEnv" -}}
{{ include "internradar.env" . }}
{{- if .Values.pgbouncer.enabled }}
  - name: DB_HOST
    value: {{ include "internradar.fullname" . }}-pgbouncer
  - name: DB_PORT
    value: "6432"
  - name: DB_BEHIND_PGBOUNCER
    value: "true"
{{- end }}
{{- end -}}

{{/* Only the database connection settings, for pods that need nothing else
     from the app Secret (PgBouncer, the backup dump). */}}
{{- define "internradar.dbEnv" -}}
{{- $secret := .Values.secrets.existingSecret -}}
{{- range list "DB_HOST" "DB_NAME" "DB_USER" "DB_PASSWORD" }}
- name: {{ . }}
  valueFrom:
    secretKeyRef: { name: {{ $secret }}, key: {{ . }} }
{{- end }}
- name: DB_PORT
  value: {{ .Values.config.DB_PORT | quote }}
{{- end -}}

{{- define "internradar.volumes" -}}
volumes:
  - name: tmp
    emptyDir: {}
{{- end -}}

{{- define "internradar.volumeMounts" -}}
volumeMounts:
  - name: tmp
    mountPath: /tmp
{{- end -}}

{{/* HTTP probe that looks like real HTTPS traffic to Django. */}}
{{- define "internradar.httpProbe" -}}
httpGet:
  path: {{ .root.Values.api.probes.path }}
  port: http
  httpHeaders:
    - name: Host
      value: {{ .root.Values.apiHost }}
    - name: X-Forwarded-Proto
      value: https
periodSeconds: {{ .probe.periodSeconds }}
timeoutSeconds: {{ .probe.timeoutSeconds }}
failureThreshold: {{ .probe.failureThreshold }}
{{- end -}}
