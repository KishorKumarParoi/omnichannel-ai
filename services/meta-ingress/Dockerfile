FROM golang:1.26-alpine AS build
WORKDIR /build
COPY go.mod main.go meta.go whatsapp.go carriers.go ./
RUN CGO_ENABLED=0 go build -trimpath -o /out/meta-ingress .

FROM scratch
COPY --from=build /out/meta-ingress /meta-ingress
USER 65532:65532
EXPOSE 8082
ENTRYPOINT ["/meta-ingress"]
