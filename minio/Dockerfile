FROM golang:1.25.3-bookworm AS build
ARG MINIO_RELEASE=RELEASE.2025-10-15T17-29-55Z
RUN CGO_ENABLED=0 GOTOOLCHAIN=local GOBIN=/out go install github.com/minio/minio@${MINIO_RELEASE}

FROM alpine:3.22
COPY --from=build /out/minio /usr/local/bin/minio
ENTRYPOINT ["minio"]
