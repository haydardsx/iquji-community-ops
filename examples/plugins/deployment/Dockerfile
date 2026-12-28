FROM golang:1.26-alpine AS build
WORKDIR /src
COPY server/go.mod server/go.sum ./
COPY server/pkg/pluginsdk ./pkg/pluginsdk
COPY examples/plugins/deployment/main.go .
RUN CGO_ENABLED=0 go build -trimpath -o /plugin main.go
FROM scratch
COPY --from=build /plugin /plugin
USER 65532:65532
ENTRYPOINT ["/plugin"]
