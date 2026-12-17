data "yandex_compute_image" "ubuntu" {
  family = "ubuntu-2404-lts"
}

# SSH key for the node, kept only in the (private, encrypted-at-rest) state
# bucket. CI reads it with `terraform output` to tunnel to the Kubernetes API.
resource "tls_private_key" "node" {
  algorithm = "ED25519"
}

resource "yandex_compute_instance" "k3s" {
  name        = "${var.name}-k3s"
  hostname    = "${var.name}-k3s"
  platform_id = "standard-v3"
  zone        = var.zone

  resources {
    cores         = var.node.cores
    memory        = var.node.memory_gb
    core_fraction = var.node.core_fraction
  }

  boot_disk {
    initialize_params {
      image_id = data.yandex_compute_image.ubuntu.id
      type     = "network-ssd"
      size     = var.node.disk_gb
    }
  }

  network_interface {
    subnet_id          = yandex_vpc_subnet.main.id
    nat                = true
    nat_ip_address     = yandex_vpc_address.ingress.external_ipv4_address[0].address
    security_group_ids = [yandex_vpc_security_group.node.id]
  }

  metadata = {
    user-data = templatefile("${path.module}/cloud-init.yaml.tftpl", {
      ssh_public_key = trimspace(tls_private_key.node.public_key_openssh)
      k3s_version    = var.k3s_version
      public_ip      = yandex_vpc_address.ingress.external_ipv4_address[0].address
    })
  }

  scheduling_policy {
    preemptible = false
  }

  allow_stopping_for_update = true

  # The image data source follows the newest ubuntu-2404-lts build; a new build
  # must not replace the only node (and the data on it) on the next apply (#201).
  # Recreate the node on purpose with `terraform apply -replace=yandex_compute_instance.k3s`.
  lifecycle {
    ignore_changes = [boot_disk[0].initialize_params[0].image_id]
  }
}
