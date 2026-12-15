resource "yandex_vpc_network" "main" {
  name = var.name
}

resource "yandex_vpc_subnet" "main" {
  name           = "${var.name}-${var.zone}"
  zone           = var.zone
  network_id     = yandex_vpc_network.main.id
  v4_cidr_blocks = ["10.10.0.0/24"]
}

# The address the DNS records point at; survives VM re-creation.
resource "yandex_vpc_address" "ingress" {
  name                = "${var.name}-ingress"
  deletion_protection = true
  external_ipv4_address {
    zone_id = var.zone
  }
}

resource "yandex_vpc_security_group" "node" {
  name       = "${var.name}-node"
  network_id = yandex_vpc_network.main.id

  ingress {
    description    = "HTTP (redirects to HTTPS, ACME HTTP-01)"
    protocol       = "TCP"
    port           = 80
    v4_cidr_blocks = ["0.0.0.0/0"]
  }
  ingress {
    description    = "HTTPS"
    protocol       = "TCP"
    port           = 443
    v4_cidr_blocks = ["0.0.0.0/0"]
  }
  ingress {
    description    = "SSH, key only"
    protocol       = "TCP"
    port           = 22
    v4_cidr_blocks = var.ssh_allowed_cidrs
  }
  ingress {
    description       = "Inside the security group"
    protocol          = "ANY"
    predefined_target = "self_security_group"
  }
  egress {
    description    = "Everything out (image pulls, Let's Encrypt, OpenAI, Resend)"
    protocol       = "ANY"
    v4_cidr_blocks = ["0.0.0.0/0"]
  }
}
