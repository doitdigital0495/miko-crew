#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/prctl.h>
#include <sys/resource.h>
#include <sys/wait.h>
#include <unistd.h>

#ifndef MIKO_SUDO
#define MIKO_SUDO "/usr/bin/sudo"
#endif

static const char name[] = "MIKO_ANDROID_SIGNING_KEY=";
static const size_t limit = 65536;

static int handoff(char *bundle, size_t size) {
  int fd[2];
  if (pipe2(fd, O_CLOEXEC) != 0) return 1;
  pid_t child = fork();
  if (child == 0) {
    char *const command[] = {MIKO_SUDO, "-n", "-u", "miko-android-signer", "-g",
      "miko-android-signer", "--", "/usr/local/libexec/miko-android-signing/receive", NULL};
    char *const env[] = {"PATH=/usr/bin:/bin", "LC_ALL=C", NULL};
    int discard = open("/dev/null", O_WRONLY);
    if (discard < 0 || dup2(discard, STDOUT_FILENO) < 0 || dup2(discard, STDERR_FILENO) < 0 ||
        dup2(fd[0], STDIN_FILENO) < 0) _exit(1);
    if (discard > STDERR_FILENO) close(discard);
    execve(MIKO_SUDO, command, env);
    _exit(1);
  }
  close(fd[0]);
  size_t sent = 0;
  while (child > 0 && sent < size) {
    ssize_t count = write(fd[1], bundle + sent, size - sent);
    if (count < 0 && errno == EINTR) continue;
    if (count <= 0) break;
    sent += (size_t)count;
  }
  close(fd[1]);
  explicit_bzero(bundle, size);
  int status;
  pid_t waited;
  do {
    waited = child > 0 ? waitpid(child, &status, 0) : -1;
  } while (waited < 0 && child > 0 && errno == EINTR);
  return sent != size || waited != child || child <= 0 || !WIFEXITED(status) || WEXITSTATUS(status) != 0;
}

int main(int argc, char **argv) {
  (void)argv;
  struct rlimit no_core = {0, 0};
  if (prctl(PR_SET_DUMPABLE, 0) != 0 || setrlimit(RLIMIT_CORE, &no_core) != 0 ||
      signal(SIGPIPE, SIG_IGN) == SIG_ERR || argc != 1 || getenv("GITHUB_ACTIONS")) {
    goto refused;
  }
  for (int fd = STDIN_FILENO; fd <= STDERR_FILENO; fd++) {
    if (fcntl(fd, F_GETFD) < 0) goto refused;
  }
  char *bundle = NULL;
  size_t size = 0;
  unsigned int matches = 0;
  for (char **item = environ; *item; item++) {
    if (strncmp(*item, name, sizeof(name) - 1) != 0) continue;
    char *value = *item + sizeof(name) - 1;
    size_t bytes = strlen(value);
    if (++matches == 1 && bytes && bytes <= limit) {
      bundle = malloc(bytes);
      if (bundle) {
        memcpy(bundle, value, bytes);
        size = bytes;
      }
    }
    // unsetenv alone leaves the original exec environment bytes in /proc.
    explicit_bzero(*item, sizeof(name) - 1 + bytes);
  }
  int cleared = clearenv();
  int result = matches != 1 || bundle == NULL || cleared != 0;
  if (!result) result = handoff(bundle, size);
  if (bundle) {
    explicit_bzero(bundle, size);
    free(bundle);
  }
  if (!result) return 0;
refused:
  fputs("The Android signing credential was not accepted.\n", stderr);
  return 1;
}
