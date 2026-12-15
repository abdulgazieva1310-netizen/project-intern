variable "cloud_id" {
  type        = string
  description = "Yandex Cloud cloud ID (console, not a secret)"
}

variable "folder_id" {
  type        = string
  description = "Folder that holds every InternRadar resource"
}

variable "zone" {
  type        = string
  default     = "kz1-a" # Almaty: .kz sites must be hosted in Kazakhstan
  description = "Availability zone"
}

variable "name" {
  type    = string
  default = "internradar"
}

variable "domain" {
  type    = string
  default = "internradar.kz"
}

variable "node" {
  description = "The single k3s node. 2 vCPU / 8 GB runs dev, prod, Postgres, Redis and Grafana."
  type = object({
    cores         = number
    memory_gb     = number
    core_fraction = number
    disk_gb       = number
  })
  default = {
    cores         = 2
    memory_gb     = 8
    core_fraction = 100
    disk_gb       = 40
  }
}

variable "k3s_version" {
  type    = string
  default = "v1.36.7+k3s1"
}

variable "ssh_allowed_cidrs" {
  description = "Who may reach SSH (22). The Kubernetes API is not exposed; CI and admins tunnel to it over SSH."
  type        = list(string)
  default     = ["0.0.0.0/0"] # key-only login; narrow it to your IP if you can
}
