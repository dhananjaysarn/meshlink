#include <jni.h>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>
#include "node.h"

// libuv needs all argv strings in one continuous block of memory
extern "C" JNIEXPORT jint JNICALL
Java_com_meshlink_chat_MainActivity_startNode(JNIEnv *env, jclass, jobjectArray args, jobjectArray envs) {
    for (int i = 0; i + 1 < env->GetArrayLength(envs); i += 2) {
        jstring k = (jstring) env->GetObjectArrayElement(envs, i), v = (jstring) env->GetObjectArrayElement(envs, i + 1);
        const char *ck = env->GetStringUTFChars(k, 0), *cv = env->GetStringUTFChars(v, 0);
        setenv(ck, cv, 1);
        env->ReleaseStringUTFChars(k, ck);
        env->ReleaseStringUTFChars(v, cv);
    }
    int argc = env->GetArrayLength(args);
    std::string block;
    std::vector<size_t> offsets;
    for (int i = 0; i < argc; i++) {
        jstring s = (jstring) env->GetObjectArrayElement(args, i);
        const char *c = env->GetStringUTFChars(s, 0);
        offsets.push_back(block.size());
        block.append(c);
        block.push_back('\0');
        env->ReleaseStringUTFChars(s, c);
    }
    char *buf = (char *) malloc(block.size());
    memcpy(buf, block.data(), block.size());
    std::vector<char *> argv;
    for (size_t o : offsets) argv.push_back(buf + o);
    return node::Start(argc, argv.data());
}
