FROM golang:1.26-alpine AS build
WORKDIR /src
COPY server/go.mod server/go.sum ./
RUN go mod download
COPY server/ .
RUN CGO_ENABLED=0 go build -trimpath -o /plugin ./cmd/plugin-example
FROM scratch
COPY --from=build /plugin /plugin
USER 65532:65532
ENTRYPOINT ["/plugin"]
