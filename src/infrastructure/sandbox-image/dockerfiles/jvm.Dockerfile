# drain's `jvm` sandbox image (ADR 0003): the `node` image plus Temurin JDKs
# 17, 21 and 25 in /opt/java/<version>, so a repo that builds TypeScript and
# Kotlin needs only this image. drain builds it on the host, with no context,
# on the node image it names in NODE_IMAGE, and tags it for a hash of both
# Dockerfiles.
#
# - JDK 17 is JAVA_HOME, and first on PATH, so the Gradle daemon runs on it.
#   It's the one JDK that every Gradle from 7.3 to 9.x supports: Gradle 9
#   needs 17 or later, and Gradle before 8.5 doesn't support 21.
# - LANG is C.UTF-8, since JDK 17 and older take their default charset from
#   the locale, and the node image sets none.
#
# Nothing here needs BuildKit, so the classic builder builds it too.
ARG NODE_IMAGE=sandcastle-drain-node:latest

FROM eclipse-temurin:17-jdk AS jdk17
FROM eclipse-temurin:21-jdk AS jdk21
FROM eclipse-temurin:25-jdk AS jdk25

FROM ${NODE_IMAGE}
COPY --from=jdk17 /opt/java/openjdk /opt/java/17
COPY --from=jdk21 /opt/java/openjdk /opt/java/21
COPY --from=jdk25 /opt/java/openjdk /opt/java/25
ENV LANG=C.UTF-8 \
    JAVA_HOME=/opt/java/17 \
    PATH="/opt/java/17/bin:$PATH"
